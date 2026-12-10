import {
  Environment,
  IncidentCategory,
  IncidentSeverity,
  IncidentStatus,
  IntegrationStatus,
  Prisma,
} from "../generated/prisma/client";
import { rulesFor, type DetectionSettings } from "../detection/rules";
import { higher, largeIncidentEvents, reopenWindowMs, severityFor } from "../incidents/lifecycle";
import { announceIncident } from "../kafka/outbox";
import { recoveryQuietMs, targetKey } from "./failure-rules";

/**
 * Lets only one transaction at a time change an integration's incidents, so two workers
 * cannot both open the same one. One lock per integration: with a lock per failure group,
 * one batch could hold A and wait for B while another held B and waited for A (a deadlock).
 */
export async function lockIncidents(
  transaction: Prisma.TransactionClient,
  organizationId: string,
  integrationId: string,
): Promise<void> {
  const lockKey = `${organizationId}:${integrationId}:incidents`;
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

/**
 * For problems found by looking at many calls: adds to the unresolved incident of this
 * group, or opens one. Returns its ID.
 */
export async function openOrTouchIncident(
  transaction: Prisma.TransactionClient,
  signal: IncidentSignal,
): Promise<string> {
  const { organizationId, integrationId, environment, groupKey, eventId, timestamp } = signal;
  await lockIncidents(transaction, organizationId, integrationId);
  const open = await transaction.incident.findFirst({
    where: {
      organizationId,
      integrationId,
      environment,
      groupKey,
      status: { not: IncidentStatus.RESOLVED },
    },
    select: { id: true },
  });
  if (!open) {
    return createOrReopenIncident(transaction, {
      ...signal,
      firstSeenAt: timestamp,
      lastSeenAt: timestamp,
      eventIds: [eventId],
    });
  }
  await transaction.incident.update({
    where: { id: open.id },
    data: { description: signal.description },
  });
  await addToIncident(transaction, organizationId, open.id, [eventId], timestamp, signal.severity);
  return open.id;
}

/**
 * Opens an incident, or reopens the last one of this group if it was resolved only
 * recently. The caller must hold the incident lock.
 */
export async function createOrReopenIncident(
  transaction: Prisma.TransactionClient,
  incident: Omit<IncidentSignal, "eventId" | "timestamp"> & {
    firstSeenAt: Date;
    lastSeenAt: Date;
    eventIds: string[];
  },
): Promise<string> {
  const { organizationId, integrationId, environment, groupKey } = incident;
  const previous = await transaction.incident.findFirst({
    where: {
      organizationId,
      integrationId,
      environment,
      groupKey,
      status: IncidentStatus.RESOLVED,
      resolvedAt: { gte: new Date(incident.firstSeenAt.getTime() - reopenWindowMs) },
    },
    orderBy: { resolvedAt: "desc" },
    select: { id: true },
  });
  let id: string;
  if (previous) {
    id = previous.id;
    await transaction.incident.update({
      where: { id },
      data: {
        status: IncidentStatus.REOPENED,
        resolvedAt: null,
        description: incident.description,
      },
    });
  } else {
    const created = await transaction.incident.create({
      data: {
        organizationId,
        integrationId,
        environment,
        groupKey,
        category: incident.category,
        severity: incident.severity,
        title: incident.title,
        description: incident.description,
        status: IncidentStatus.DETECTED,
        firstSeenAt: incident.firstSeenAt,
        lastSeenAt: incident.lastSeenAt,
      },
      select: { id: true },
    });
    id = created.id;
  }
  await transaction.incidentStatusHistory.create({
    data: {
      organizationId,
      incidentId: id,
      ...(previous ? { fromStatus: IncidentStatus.RESOLVED } : {}),
      toStatus: previous ? IncidentStatus.REOPENED : IncidentStatus.DETECTED,
    },
  });
  await addToIncident(
    transaction,
    organizationId,
    id,
    incident.eventIds,
    incident.lastSeenAt,
    incident.severity,
  );
  await announceIncident(transaction, id, previous ? "reopened" : "opened");
  return id;
}

/** Attaches events to an incident and raises its severity if its impact has grown. */
export async function addToIncident(
  transaction: Prisma.TransactionClient,
  organizationId: string,
  incidentId: string,
  eventIds: string[],
  seenAt: Date,
  baseSeverity: IncidentSeverity,
): Promise<{ lastSeenAt: Date }> {
  await transaction.incidentEvent.createMany({
    data: eventIds.map((eventId) => ({ organizationId, incidentId, eventId })),
    skipDuplicates: true,
  });
  const incident = await transaction.incident.findUniqueOrThrow({
    where: { id: incidentId },
    select: {
      integrationId: true,
      environment: true,
      category: true,
      severity: true,
      firstSeenAt: true,
      lastSeenAt: true,
      integration: { select: { detectionSettings: { select: { settings: true } } } },
    },
  });
  // Counting stops where severity stops caring. An exact count would be made again for
  // every failure, and would get slower the longer an outage lasts.
  const events = await transaction.incidentEvent.count({
    where: { incidentId },
    take: largeIncidentEvents,
  });
  const lastSeenAt = seenAt > incident.lastSeenAt ? seenAt : incident.lastSeenAt;
  const settings = incident.integration.detectionSettings?.settings as
    | DetectionSettings
    | undefined;
  const alike = await transaction.incident.findMany({
    where: {
      integrationId: incident.integrationId,
      environment: incident.environment,
      category: incident.category,
      status: { not: IncidentStatus.RESOLVED },
    },
    select: { title: true },
  });
  const impact = severityFor(baseSeverity, {
    importance: settings?.importance ?? "normal",
    events,
    minutes: (lastSeenAt.getTime() - incident.firstSeenAt.getTime()) / 60_000,
    // Titles start with the operation's name.
    operationsAffected: new Set(alike.map((item) => item.title.split(" — ")[0])).size,
  });
  await transaction.incident.update({
    where: { id: incidentId },
    // Severity only goes up by itself; a person decides when it has passed.
    data: { lastSeenAt, severity: higher(incident.severity, impact) },
  });
  return { lastSeenAt };
}

/**
 * Resolves incidents that have been quiet long enough and whose endpoint has succeeded
 * several times since the last failure. Returns the IDs it resolved.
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
    select: { id: true },
    orderBy: { id: "asc" },
  });

  const saved = await transaction.detectionSettings.findUnique({ where: { integrationId } });
  const { recoverySuccesses } = rulesFor(saved?.settings as DetectionSettings | undefined, "");

  const resolved: string[] = [];
  for (const candidate of candidates) {
    await lockIncidents(transaction, organizationId, integrationId);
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
    // One success can be luck.
    const successes = await transaction.apiEvent.count({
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
      take: recoverySuccesses,
    });
    if (successes < recoverySuccesses) {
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
    await announceIncident(transaction, candidate.id, "resolved");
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
    // Written only when it changes: every batch of a busy integration would otherwise
    // wait its turn to update the same row.
    await transaction.integration.updateMany({
      where: { id: integrationId, status: { not: status } },
      data: { status, updatedAt: new Date() },
    });
  }
}
