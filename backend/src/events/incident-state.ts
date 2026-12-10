import {
  Environment,
  IncidentCategory,
  IncidentSeverity,
  IncidentStatus,
  IntegrationStatus,
  Prisma,
} from "../generated/prisma/client";
import { recoveryQuietMs, targetKey } from "./failure-rules";

/** Serialises changes to one failure group across concurrent workers. */
export async function lockIncidentGroup(
  transaction: Prisma.TransactionClient,
  organizationId: string,
  integrationId: string,
  environment: string,
  groupKey: string,
): Promise<void> {
  const lockKey = `${organizationId}:${integrationId}:${environment}:${groupKey}`;
  await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
}

export type IncidentSignal = {
  organizationId: string;
  integrationId: string;
  environment: Environment;
  groupKey: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  title: string;
  description: string;
  /** An event that shows the problem. */
  eventId: string;
  timestamp: Date;
};

const severityOrder: IncidentSeverity[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

/**
 * For problems found by looking at many calls: adds to the open incident of this group, or
 * opens one. Returns its ID.
 */
export async function openOrTouchIncident(
  transaction: Prisma.TransactionClient,
  signal: IncidentSignal,
): Promise<string> {
  const { organizationId, integrationId, environment, groupKey, eventId, timestamp } = signal;
  await lockIncidentGroup(transaction, organizationId, integrationId, environment, groupKey);
  const open = await transaction.incident.findFirst({
    where: {
      organizationId,
      integrationId,
      environment,
      groupKey,
      status: { not: IncidentStatus.RESOLVED },
    },
    select: { id: true, severity: true, lastSeenAt: true },
  });
  let id = open?.id;
  if (open) {
    const worse = severityOrder.indexOf(signal.severity) > severityOrder.indexOf(open.severity);
    await transaction.incident.update({
      where: { id: open.id },
      data: {
        lastSeenAt: timestamp > open.lastSeenAt ? timestamp : open.lastSeenAt,
        description: signal.description,
        severity: worse ? signal.severity : open.severity,
      },
    });
  } else {
    const incident = await transaction.incident.create({
      data: {
        organizationId,
        integrationId,
        environment,
        groupKey,
        category: signal.category,
        severity: signal.severity,
        title: signal.title,
        description: signal.description,
        status: IncidentStatus.OPEN,
        firstSeenAt: timestamp,
        lastSeenAt: timestamp,
      },
      select: { id: true },
    });
    id = incident.id;
    await transaction.incidentStatusHistory.create({
      data: { organizationId, incidentId: id, toStatus: IncidentStatus.OPEN },
    });
  }
  await transaction.incidentEvent.createMany({
    data: [{ organizationId, incidentId: id!, eventId }],
    skipDuplicates: true,
  });
  return id!;
}

/**
 * Resolves incidents that have been quiet long enough and whose endpoint has succeeded
 * since the last failure. Returns the IDs it resolved.
 */
export async function resolveRecoveredIncidents(
  transaction: Prisma.TransactionClient,
  organizationId: string,
  integrationId: string,
): Promise<string[]> {
  const quietSince = new Date(Date.now() - recoveryQuietMs);
  const candidates = await transaction.incident.findMany({
    where: {
      integrationId,
      status: { not: IncidentStatus.RESOLVED },
      // A changed response does not change back because calls succeed, and anomalies are
      // resolved by the anomaly check.
      category: { notIn: [IncidentCategory.SCHEMA_CHANGE, IncidentCategory.ANOMALY] },
      lastSeenAt: { lte: quietSince },
    },
    select: { id: true, environment: true, groupKey: true },
    orderBy: { id: "asc" },
  });

  const resolved: string[] = [];
  for (const candidate of candidates) {
    await lockIncidentGroup(
      transaction,
      organizationId,
      integrationId,
      candidate.environment,
      candidate.groupKey,
    );
    // Read again: a new failure may have arrived while waiting for the lock.
    const incident = await transaction.incident.findUnique({
      where: { id: candidate.id },
      select: {
        status: true,
        lastSeenAt: true,
        environment: true,
        events: {
          take: 1,
          select: { event: { select: { operation: true, endpoint: true } } },
        },
      },
    });
    const failed = incident?.events[0]?.event;
    if (
      !incident ||
      !failed ||
      incident.status === IncidentStatus.RESOLVED ||
      incident.lastSeenAt > quietSince
    ) {
      continue;
    }
    const success = await transaction.apiEvent.findFirst({
      where: {
        integrationId,
        targetKey: targetKey(
          integrationId,
          incident.environment,
          failed.operation,
          failed.endpoint,
        ),
        failureGroupKey: null,
        statusCode: { gte: 200, lt: 400 },
        timestamp: { gt: incident.lastSeenAt },
      },
      select: { id: true },
    });
    if (!success) {
      continue;
    }
    await transaction.incident.update({
      where: { id: candidate.id },
      data: { status: IncidentStatus.RESOLVED, resolvedAt: new Date() },
    });
    // No changedById: the system resolved it.
    await transaction.incidentStatusHistory.create({
      data: {
        organizationId,
        incidentId: candidate.id,
        fromStatus: incident.status,
        toStatus: IncidentStatus.RESOLVED,
      },
    });
    resolved.push(candidate.id);
  }
  return resolved;
}

/** Sets an integration's health from its unresolved incidents. */
export async function refreshIntegrationStatus(
  transaction: Prisma.TransactionClient,
  integrationId: string,
  successObserved: boolean,
): Promise<void> {
  const activeIncidents = await transaction.incident.findMany({
    where: { integrationId, status: { not: IncidentStatus.RESOLVED } },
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
      : successObserved
        ? IntegrationStatus.HEALTHY
        : undefined;
  if (status) {
    await transaction.integration.update({
      where: { id: integrationId },
      data: { status, updatedAt: new Date() },
    });
  }
}
