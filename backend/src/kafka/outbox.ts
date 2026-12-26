import type { Prisma } from "../generated/prisma/client";
import { queueNotifications } from "../notifications/enqueue";
import { partitionKey } from "./batch-message";
import { topics, usingKafka } from "./topics";

export type IncidentChange = "opened" | "reopened" | "resolved" | "status_changed";

/**
 * Records that an incident changed, for other systems to hear about through Kafka. Call it
 * inside the transaction that makes the change: then the message exists exactly when the
 * change was saved.
 */
export async function announceIncident(
  transaction: Prisma.TransactionClient,
  incidentId: string,
  change: IncidentChange,
): Promise<void> {
  await queueNotifications(transaction, incidentId, change);
  if (!usingKafka()) return;
  const incident = await transaction.incident.findUniqueOrThrow({
    where: { id: incidentId },
    select: {
      organizationId: true,
      integrationId: true,
      environment: true,
      category: true,
      severity: true,
      status: true,
      title: true,
      firstSeenAt: true,
      resolvedAt: true,
    },
  });
  const payload = {
    ...incident,
    type: `incident.${change}`,
    incidentId,
    firstSeenAt: incident.firstSeenAt.toISOString(),
    resolvedAt: incident.resolvedAt?.toISOString() ?? null,
    occurredAt: new Date().toISOString(),
  };
  const destinations: string[] = [topics.incidents];
  if (change === "opened" || change === "reopened") {
    if (incident.category === "SCHEMA_CHANGE") destinations.push(topics.schemaChanges);
    if (incident.category === "ANOMALY") destinations.push(topics.anomalies);
  }
  await transaction.outboxMessage.createMany({
    data: destinations.map((topic) => ({
      organizationId: incident.organizationId,
      topic,
      key: partitionKey(incident.organizationId, incident.integrationId),
      payload,
    })),
  });
}
