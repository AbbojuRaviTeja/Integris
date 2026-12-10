import { randomUUID } from "node:crypto";
import { lockIncidents, openOrTouchIncident } from "../events/incident-state";
import {
  Environment,
  IncidentCategory,
  IncidentSeverity,
  Prisma,
} from "../generated/prisma/client";
import {
  changeFingerprint,
  compareShapes,
  describeChange,
  mergeShapes,
  nextShape,
  overallClassification,
  type Classification,
  type Shape,
  type ShapeChange,
} from "./shape";

export type ObservedResponse = {
  organizationId: string;
  integrationId: string;
  environment: Environment;
  targetKey: string;
  operation: string;
  endpoint: string | null;
  eventId: string;
  timestamp: Date;
  shape: Shape;
  /** Responses merged into the first version before anything is compared with it. */
  learningSamples: number;
  /** Responses in a row that must show the same change before it is believed. */
  confirmationSamples: number;
};

/**
 * Records the shape of one successful response. One different response proves nothing, so a
 * change becomes a new version only after it has been seen several times in a row.
 * Returns the ID of the incident it opened or added to, if any.
 */
export async function observeResponse(
  transaction: Prisma.TransactionClient,
  observed: ObservedResponse,
): Promise<string | null> {
  const { organizationId, integrationId, environment, targetKey, shape, timestamp } = observed;
  await lockIncidents(transaction, organizationId, integrationId);

  const rows = await transaction.responseSchema.findMany({
    where: { integrationId, targetKey, status: { not: "SUPERSEDED" } },
  });
  const current = rows.find((row) => row.status !== "CANDIDATE");
  const candidate = rows.find((row) => row.status === "CANDIDATE");
  const base = {
    organizationId,
    integrationId,
    environment,
    targetKey,
    operation: observed.operation,
    endpoint: observed.endpoint,
    firstSeenAt: timestamp,
    lastSeenAt: timestamp,
  };

  if (!current) {
    await transaction.responseSchema.create({
      data: { ...base, id: randomUUID(), version: 1, status: "LEARNING", shape: toJson(shape) },
    });
    return null;
  }
  const currentShape = current.shape as unknown as Shape;
  if (current.status === "LEARNING") {
    await transaction.responseSchema.update({
      where: { id: current.id },
      data: {
        shape: toJson(mergeShapes(currentShape, shape)),
        observations: { increment: 1 },
        status: current.observations + 1 >= observed.learningSamples ? "CURRENT" : "LEARNING",
        lastSeenAt: timestamp,
      },
    });
    return null;
  }

  const changes = compareShapes(currentShape, shape);
  if (changes.length === 0) {
    await transaction.responseSchema.update({
      where: { id: current.id },
      data: { observations: { increment: 1 }, lastSeenAt: timestamp },
    });
    // The run of different responses is broken.
    if (candidate) await transaction.responseSchema.delete({ where: { id: candidate.id } });
    return null;
  }

  const fingerprint = changeFingerprint(changes);
  const repeated = candidate?.fingerprint === fingerprint ? candidate : undefined;
  if (candidate && !repeated) {
    await transaction.responseSchema.delete({ where: { id: candidate.id } });
  }
  const seen = (repeated?.observations ?? 0) + 1;
  const seenShape = repeated ? mergeShapes(repeated.shape as unknown as Shape, shape) : shape;
  const id = repeated?.id ?? randomUUID();
  const confirmed = seen >= observed.confirmationSamples;
  const classification = overallClassification(changes);
  if (confirmed && !current.pinned) {
    await transaction.responseSchema.update({
      where: { id: current.id },
      data: { status: "SUPERSEDED" },
    });
  }
  // A shape a person asked for is never replaced by what is observed.
  const replaces = confirmed && !current.pinned;
  const data = {
    status: replaces ? ("CURRENT" as const) : ("CANDIDATE" as const),
    version: current.version + 1,
    shape: toJson(replaces ? nextShape(currentShape, seenShape) : seenShape),
    observations: seen,
    changes: toJson(changes),
    classification,
    fingerprint,
    lastSeenAt: timestamp,
  };
  await transaction.responseSchema.upsert({
    where: { id },
    create: { ...base, ...data, id },
    update: data,
  });

  if (!confirmed || classification === "NON_BREAKING") return null;
  // The difference from an expected shape lasts until the provider fixes it. Report it
  // when it is confirmed, not again for every response after that.
  if (current.pinned && seen > observed.confirmationSamples) return null;
  return reportIncident(transaction, observed, changes, classification);
}

/** One open incident per endpoint, however many changes it collects. */
function reportIncident(
  transaction: Prisma.TransactionClient,
  observed: ObservedResponse,
  changes: ShapeChange[],
  classification: Classification,
): Promise<string> {
  return openOrTouchIncident(transaction, {
    ...observed,
    groupKey: schemaGroup(observed.targetKey),
    category: IncidentCategory.SCHEMA_CHANGE,
    severity: classification === "BREAKING" ? IncidentSeverity.HIGH : IncidentSeverity.MEDIUM,
    title: `${observed.operation} — response schema changed`,
    description: `The response changed: ${changes.map(describeChange).join("; ")}.`,
  });
}

function schemaGroup(targetKey: string): string {
  return `schema:${targetKey}`;
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}
