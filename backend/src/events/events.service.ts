import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { IncidentStatus, Prisma } from "../generated/prisma/client";
import { analyticsEnabled, toAnalyticsEvent } from "../analytics/analytics-event";
import { PrismaService } from "../database/prisma.service";
import { checkAnomalies } from "../anomaly/anomaly-check";
import { rulesFor, type DetectionSettings } from "../detection/rules";
import { checkWindowRules, type Target } from "../detection/window-rules";
import { observeResponse } from "../schemas/observe-response";
import { parseShape } from "../schemas/shape";
import type { IngestEventDto } from "./events.dto";
import type { ApiKeyPrincipal } from "./events.types";
import {
  detectFailure,
  failureThresholds,
  reachesThreshold,
  targetKey,
  type DetectedFailure,
} from "./failure-rules";
import {
  addToIncident,
  createOrReopenIncident,
  lockIncidents,
  refreshIntegrationStatus,
  resolveRecoveredIncidents,
} from "./incident-state";
import { normalizeEvent } from "./normalize-event";

type RecordedFailure = {
  organizationId: string;
  integrationId: string;
  environment: IngestEventDto["environment"];
  eventId: string;
  timestamp: Date;
  failure: DetectedFailure;
  windowMs: number;
  required: number;
};

@Injectable()
export class EventsService {
  constructor(private readonly prisma: PrismaService) {}

  async ingest(apiKey: ApiKeyPrincipal, input: IngestEventDto[]) {
    const integrationIds = [...new Set(input.map((event) => event.integrationId))];
    if (apiKey.integrationId && integrationIds.some((id) => id !== apiKey.integrationId)) {
      throw new ForbiddenException("This API key is restricted to a different integration.");
    }

    return this.prisma.withOrganization(
      apiKey.organizationId,
      async (transaction) => {
        const integrations = await transaction.integration.findMany({
          where: { id: { in: integrationIds } },
          select: { id: true, name: true, provider: true, monitoringEnabled: true },
        });
        if (integrations.length !== integrationIds.length) {
          throw new BadRequestException("One or more integration IDs are not in this workspace.");
        }
        const integrationById = new Map(
          integrations.map((integration) => [integration.id, integration]),
        );
        const saved = await transaction.detectionSettings.findMany({
          where: { integrationId: { in: integrationIds } },
        });
        const settingsById = new Map(
          saved.map((row) => [row.integrationId, row.settings as DetectionSettings]),
        );
        // The newest call to each target in this batch, for rules about many calls together.
        const targets = new Map<string, Target>();
        const forAnalytics: Prisma.AnalyticsOutboxCreateManyInput[] = [];
        let accepted = 0;
        let duplicates = 0;
        // Incident ID to the latest failure it received in this batch.
        const touchedIncidents = new Map<string, { integrationId: string; lastSeenAt: Date }>();
        const successByIntegration = new Map<string, boolean>();

        const receivedAt = new Date();
        const events = input
          .map((event) => ({
            event,
            timestamp: event.timestamp ? new Date(event.timestamp) : receivedAt,
          }))
          .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

        // Taken now and in a fixed order, so two batches that report failures for the same
        // integrations cannot wait for each other.
        const failing = events.filter(({ event }) => {
          const integration = integrationById.get(event.integrationId);
          if (!integration?.monitoringEnabled) return false;
          const rules = rulesFor(settingsById.get(integration.id), event.operation);
          return detectFailure(event, integration.id, rules) !== null;
        });
        for (const id of [...new Set(failing.map(({ event }) => event.integrationId))].sort()) {
          await lockIncidents(transaction, apiKey.organizationId, id);
        }

        for (const { event, timestamp } of events) {
          const integration = integrationById.get(event.integrationId);
          if (!integration) {
            throw new BadRequestException("Integration not found.");
          }
          if (timestamp.getTime() > Date.now() + 5 * 60 * 1000) {
            throw new BadRequestException(
              "Event timestamps cannot be more than five minutes in the future.",
            );
          }
          const rules = rulesFor(settingsById.get(integration.id), event.operation);
          const failure = detectFailure(event, integration.id, rules);
          const target = targetKey(
            integration.id,
            event.environment,
            event.operation,
            event.endpoint,
          );
          const canonical = normalizeEvent(event, {
            organizationId: apiKey.organizationId,
            integration,
            failure,
            receivedAt,
          });
          const { tenantId, ...fields } = canonical;
          // ON CONFLICT DO NOTHING: a failed INSERT would abort the whole PostgreSQL
          // transaction, so duplicates must not raise.
          const inserted = await transaction.apiEvent.createMany({
            data: [
              {
                ...fields,
                organizationId: tenantId,
                targetKey: target,
                failureGroupKey: failure?.groupKey ?? null,
              },
            ],
            skipDuplicates: true,
          });
          if (inserted.count === 0) {
            duplicates += 1;
            continue;
          }
          accepted += 1;
          if (analyticsEnabled()) {
            forAnalytics.push({
              organizationId: tenantId,
              event: toAnalyticsEvent(canonical),
            });
          }
          const succeeded =
            !failure &&
            event.statusCode !== undefined &&
            event.statusCode >= 200 &&
            event.statusCode < 400;
          successByIntegration.set(
            integration.id,
            (successByIntegration.get(integration.id) ?? false) || succeeded,
          );

          if (!integration.monitoringEnabled) {
            continue;
          }
          targets.set(target, {
            organizationId: apiKey.organizationId,
            integrationId: integration.id,
            environment: event.environment,
            targetKey: target,
            operation: fields.operation,
            eventId: event.eventId,
            timestamp,
          });
          const shape = succeeded && event.responseShape ? parseShape(event.responseShape) : null;
          if (shape) {
            await observeResponse(transaction, {
              organizationId: apiKey.organizationId,
              integrationId: integration.id,
              environment: event.environment,
              targetKey: target,
              operation: fields.operation,
              endpoint: fields.endpoint,
              eventId: event.eventId,
              timestamp,
              shape,
              learningSamples: rules.schemaLearningSamples,
              confirmationSamples: rules.schemaConfirmationSamples,
            });
          }
          if (!failure) {
            continue;
          }
          const incident = await this.recordFailure(transaction, {
            organizationId: apiKey.organizationId,
            integrationId: integration.id,
            environment: event.environment,
            eventId: event.eventId,
            timestamp,
            failure,
            windowMs: rules.windowMinutes * 60_000,
            required: rules.failuresToOpen ?? failureThresholds[failure.category],
          });
          if (incident) {
            touchedIncidents.set(incident.id, {
              integrationId: integration.id,
              lastSeenAt: incident.lastSeenAt,
            });
          }
        }

        // In the same transaction as the events, so analytics misses none.
        if (forAnalytics.length) {
          await transaction.analyticsOutbox.createMany({ data: forAnalytics });
        }

        // In a fixed order, so two workers cannot wait for each other's locks.
        for (const [key, target] of [...targets].sort(([a], [b]) => a.localeCompare(b))) {
          const rules = rulesFor(settingsById.get(target.integrationId), target.operation);
          for (const id of await checkWindowRules(transaction, target, rules)) {
            touchedIncidents.set(id, {
              integrationId: target.integrationId,
              lastSeenAt: targets.get(key)!.timestamp,
            });
          }
        }

        const resolved: string[] = [];
        for (const [integrationId, successObserved] of successByIntegration) {
          if (!integrationById.get(integrationId)?.monitoringEnabled) {
            continue;
          }
          if (successObserved) {
            resolved.push(
              ...(await resolveRecoveredIncidents(
                transaction,
                apiKey.organizationId,
                integrationId,
              )),
            );
          }
          await refreshIntegrationStatus(transaction, integrationId, successObserved);
        }

        // The end of the latest period each integration received calls in.
        const anomalyChecks = new Map<string, number>();
        for (const target of targets.values()) {
          const rule = rulesFor(settingsById.get(target.integrationId), "").anomaly;
          if (!rule) continue;
          const size = rule.periodMinutes * 60_000;
          const periodEnd = (Math.floor(target.timestamp.getTime() / size) + 1) * size;
          anomalyChecks.set(
            target.integrationId,
            Math.max(periodEnd, anomalyChecks.get(target.integrationId) ?? 0),
          );
        }

        return {
          accepted,
          duplicates,
          anomalyChecks: [...anomalyChecks].map(([integrationId, periodEnd]) => ({
            integrationId,
            periodEnd,
          })),
          incidents: [...touchedIncidents.keys()],
          resolved,
          recoveryChecks: [...touchedIncidents.values()],
        };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
  }

  /** Compares the period ending at `periodEnd` with the integration's normal behaviour. */
  async checkAnomalies(organizationId: string, integrationId: string, periodEnd: number) {
    return this.prisma.withOrganization(
      organizationId,
      async (transaction) => {
        const result = await checkAnomalies(
          transaction,
          organizationId,
          integrationId,
          new Date(periodEnd),
        );
        if (result.opened.length || result.resolved.length) {
          await refreshIntegrationStatus(transaction, integrationId, true);
        }
        return result;
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
  }

  /** Resolves anything that has recovered since its last failure. */
  async checkRecovery(organizationId: string, integrationId: string) {
    return this.prisma.withOrganization(organizationId, async (transaction) => {
      const integration = await transaction.integration.findUnique({
        where: { id: integrationId },
        select: { monitoringEnabled: true },
      });
      if (!integration?.monitoringEnabled) {
        return { resolved: [] };
      }
      const resolved = await resolveRecoveredIncidents(transaction, organizationId, integrationId);
      if (resolved.length > 0) {
        await refreshIntegrationStatus(transaction, integrationId, true);
      }
      return { resolved };
    });
  }

  /**
   * Adds a failure to its open incident, or opens one once enough failures have piled up.
   * Returns null while the failure is still below the threshold.
   */
  private async recordFailure(
    transaction: Prisma.TransactionClient,
    {
      organizationId,
      integrationId,
      environment,
      eventId,
      timestamp,
      failure,
      windowMs,
      required,
    }: RecordedFailure,
  ): Promise<{ id: string; lastSeenAt: Date } | null> {
    await lockIncidents(transaction, organizationId, integrationId);
    const existing = await transaction.incident.findFirst({
      where: {
        organizationId,
        integrationId,
        environment,
        groupKey: failure.groupKey,
        status: { not: IncidentStatus.RESOLVED },
      },
      select: { id: true },
    });
    if (existing) {
      const { lastSeenAt } = await addToIncident(
        transaction,
        organizationId,
        existing.id,
        [eventId],
        timestamp,
        failure.severity,
      );
      return { id: existing.id, lastSeenAt };
    }

    // Failures already attached to a resolved incident do not count again.
    const recent = await transaction.apiEvent.findMany({
      where: {
        integrationId,
        environment,
        failureGroupKey: failure.groupKey,
        timestamp: {
          gte: new Date(timestamp.getTime() - windowMs),
          lte: new Date(timestamp.getTime() + windowMs),
        },
        incidentEvents: { none: {} },
      },
      orderBy: { timestamp: "asc" },
      select: { eventId: true, timestamp: true },
    });
    const first = recent[0];
    const last = recent[recent.length - 1];
    if (
      !first ||
      !last ||
      !reachesThreshold(
        recent.map((event) => event.timestamp),
        required,
        windowMs,
      )
    ) {
      return null;
    }

    const id = await createOrReopenIncident(transaction, {
      organizationId,
      integrationId,
      environment,
      groupKey: failure.groupKey,
      title: failure.title,
      description: failure.description,
      category: failure.category,
      severity: failure.severity,
      firstSeenAt: first.timestamp,
      lastSeenAt: last.timestamp,
      eventIds: recent.map((event) => event.eventId),
    });
    return { id, lastSeenAt: last.timestamp };
  }
}
