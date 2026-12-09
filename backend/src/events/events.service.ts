import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { createHash } from "node:crypto";
import {
  Environment,
  IncidentCategory,
  IncidentSeverity,
  IncidentStatus,
  IntegrationStatus,
  Prisma,
} from "../generated/prisma/client";
import { PrismaService } from "../database/prisma.service";
import type { IngestEventDto } from "./events.dto";
import type { ApiKeyPrincipal } from "./events.types";

type DetectedFailure = {
  category: IncidentCategory;
  severity: IncidentSeverity;
  title: string;
  description: string;
  groupKey: string;
};

function isUniqueConstraint(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function detectFailure(event: IngestEventDto, integrationId: string): DetectedFailure | null {
  const errorType = (event.errorType ?? "").toUpperCase();
  const status = event.statusCode;
  let category: IncidentCategory | null = null;
  let severity: IncidentSeverity = IncidentSeverity.MEDIUM;

  if (status === 401 || /AUTHENTICATION|UNAUTHORIZED|CREDENTIAL/.test(errorType)) {
    category = IncidentCategory.AUTHENTICATION;
    severity = IncidentSeverity.HIGH;
  } else if (status === 403 || /PERMISSION|FORBIDDEN/.test(errorType)) {
    category = IncidentCategory.PERMISSION;
    severity = IncidentSeverity.HIGH;
  } else if (status === 429 || /RATE.?LIMIT/.test(errorType)) {
    category = IncidentCategory.RATE_LIMIT;
  } else if (/TIMEOUT/.test(errorType)) {
    category = IncidentCategory.TIMEOUT;
    severity = IncidentSeverity.HIGH;
  } else if (/DNS/.test(errorType)) {
    category = IncidentCategory.DNS;
    severity = IncidentSeverity.HIGH;
  } else if (/TLS|CERTIFICATE/.test(errorType)) {
    category = IncidentCategory.TLS;
    severity = IncidentSeverity.HIGH;
  } else if (/CONNECTION|ECONN/.test(errorType)) {
    category = IncidentCategory.CONNECTION;
    severity = IncidentSeverity.HIGH;
  } else if (status !== undefined && status >= 500) {
    category = IncidentCategory.PROVIDER_SERVER_ERROR;
    severity = IncidentSeverity.HIGH;
  } else if (event.latencyMs !== undefined && event.latencyMs >= 3_000) {
    category = IncidentCategory.HIGH_LATENCY;
  } else if (status !== undefined && status >= 400) {
    category = IncidentCategory.UNEXPECTED_STATUS;
  } else if (errorType) {
    category = IncidentCategory.UNKNOWN;
  }

  if (!category) {
    return null;
  }
  const endpoint = event.endpoint ?? event.operation;
  const groupKey = createHash("sha256")
    .update(
      [
        integrationId,
        event.environment,
        category,
        event.operation.trim().toLowerCase(),
        endpoint.trim().toLowerCase(),
      ].join(":"),
    )
    .digest("hex");
  const label = category.toLowerCase().replace(/_/g, " ");
  const statusText = status === undefined ? "" : ` (HTTP ${status})`;
  return {
    category,
    severity,
    title: `${event.operation.trim()} — ${label}`,
    description: `Detected ${label}${statusText} on ${endpoint}.`,
    groupKey,
  };
}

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
        let accepted = 0;
        let duplicates = 0;
        const createdIncidentIds = new Set<string>();
        const signalByIntegration = new Map<
          string,
          { successObserved: boolean; eventsAccepted: boolean }
        >();

        for (const event of input) {
          const integration = integrationById.get(event.integrationId);
          if (!integration) {
            throw new BadRequestException("Integration not found.");
          }
          const eventTimestamp = event.timestamp ? new Date(event.timestamp) : new Date();
          if (eventTimestamp.getTime() > Date.now() + 5 * 60 * 1000) {
            throw new BadRequestException(
              "Event timestamps cannot be more than five minutes in the future.",
            );
          }
          let storedEvent;
          try {
            storedEvent = await transaction.apiEvent.create({
              data: {
                organizationId: apiKey.organizationId,
                integrationId: integration.id,
                eventId: event.eventId,
                provider: integration.provider,
                operation: event.operation.trim(),
                method: event.method?.toUpperCase() ?? null,
                endpoint: event.endpoint ?? null,
                statusCode: event.statusCode ?? null,
                latencyMs: event.latencyMs ?? null,
                errorType: event.errorType ?? null,
                timestamp: eventTimestamp,
                environment: event.environment,
                traceId: event.traceId ?? null,
              },
              select: { eventId: true, timestamp: true },
            });
          } catch (error) {
            if (isUniqueConstraint(error)) {
              duplicates += 1;
              continue;
            }
            throw error;
          }
          accepted += 1;
          const signal = signalByIntegration.get(integration.id) ?? {
            successObserved: false,
            eventsAccepted: false,
          };
          signal.eventsAccepted = true;
          signal.successObserved ||=
            event.statusCode !== undefined &&
            event.statusCode >= 200 &&
            event.statusCode < 400 &&
            !event.errorType;
          signalByIntegration.set(integration.id, signal);

          if (!integration.monitoringEnabled) {
            continue;
          }
          const failure = detectFailure(event, integration.id);
          if (!failure) {
            continue;
          }
          const lockKey = `${apiKey.organizationId}:${integration.id}:${event.environment}:${failure.groupKey}`;
          await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
          const existingIncident = await transaction.incident.findFirst({
            where: {
              organizationId: apiKey.organizationId,
              integrationId: integration.id,
              environment: event.environment,
              groupKey: failure.groupKey,
              status: { not: IncidentStatus.RESOLVED },
            },
            orderBy: { lastSeenAt: "desc" },
            select: { id: true, lastSeenAt: true },
          });
          const incident = existingIncident
            ? await transaction.incident.update({
                where: { id: existingIncident.id },
                data: {
                  lastSeenAt:
                    storedEvent.timestamp > existingIncident.lastSeenAt
                      ? storedEvent.timestamp
                      : existingIncident.lastSeenAt,
                },
                select: { id: true },
              })
            : await transaction.incident.create({
                data: {
                  organizationId: apiKey.organizationId,
                  integrationId: integration.id,
                  title: failure.title,
                  description: failure.description,
                  category: failure.category,
                  severity: failure.severity,
                  status: IncidentStatus.OPEN,
                  environment: event.environment,
                  groupKey: failure.groupKey,
                  firstSeenAt: storedEvent.timestamp,
                  lastSeenAt: storedEvent.timestamp,
                },
                select: { id: true },
              });
          if (!existingIncident) {
            await transaction.incidentStatusHistory.create({
              data: {
                organizationId: apiKey.organizationId,
                incidentId: incident.id,
                toStatus: IncidentStatus.OPEN,
              },
            });
          }
          await transaction.incidentEvent.create({
            data: {
              organizationId: apiKey.organizationId,
              incidentId: incident.id,
              eventId: storedEvent.eventId,
            },
          });
          createdIncidentIds.add(incident.id);
        }

        for (const [integrationId, signal] of signalByIntegration) {
          const integration = integrationById.get(integrationId);
          if (!integration?.monitoringEnabled || !signal.eventsAccepted) {
            continue;
          }
          const activeIncidents = await transaction.incident.findMany({
            where: {
              integrationId,
              status: { not: IncidentStatus.RESOLVED },
            },
            select: { severity: true },
          });
          const status = activeIncidents.some(
            (incident) =>
              incident.severity === IncidentSeverity.HIGH ||
              incident.severity === IncidentSeverity.CRITICAL,
          )
            ? IntegrationStatus.FAILING
            : activeIncidents.length > 0
              ? IntegrationStatus.DEGRADED
              : signal.successObserved
                ? IntegrationStatus.HEALTHY
                : undefined;
          if (status) {
            await transaction.integration.update({
              where: { id: integrationId },
              data: { status, updatedAt: new Date() },
            });
          }
        }

        return {
          accepted,
          duplicates,
          incidents: [...createdIncidentIds],
        };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
  }
}
