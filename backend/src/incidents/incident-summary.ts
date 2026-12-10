import { targetKey } from "../events/failure-rules";
import type { Environment, Prisma } from "../generated/prisma/client";

type Incident = {
  id: string;
  integrationId: string;
  environment: Environment;
  firstSeenAt: Date;
  lastSeenAt: Date;
  events: { event: { operation: string; endpoint: string | null } }[];
};

/** Things that happened this close to an incident may be connected with it. */
const nearbyMs = 10 * 60 * 1000;

/** What the whole of an incident looks like, beyond its latest events. */
export async function summarize(
  transaction: Prisma.TransactionClient,
  incident: Incident,
  recoverySuccesses: number,
) {
  const endpoints = await transaction.$queryRaw<
    { operation: string; endpoint: string | null; count: number }[]
  >`
    SELECT e.operation, e.endpoint, count(*)::int AS count
    FROM incident_events i
    JOIN api_events e ON e.organization_id = i.organization_id AND e.event_id = i.event_id
    WHERE i.incident_id = ${incident.id}::uuid
    GROUP BY 1, 2
    ORDER BY 3 DESC, 1
    LIMIT 20`;
  const results = await transaction.$queryRaw<{ result: string; count: number }[]>`
    SELECT coalesce('HTTP ' || e.status_code, e.error_type, 'No status') AS result,
           count(*)::int AS count
    FROM incident_events i
    JOIN api_events e ON e.organization_id = i.organization_id AND e.event_id = i.event_id
    WHERE i.incident_id = ${incident.id}::uuid
    GROUP BY 1
    ORDER BY 2 DESC, 1
    LIMIT 10`;
  const related = await transaction.incident.findMany({
    where: {
      id: { not: incident.id },
      integrationId: incident.integrationId,
      environment: incident.environment,
      firstSeenAt: { lte: new Date(incident.lastSeenAt.getTime() + nearbyMs) },
      lastSeenAt: { gte: new Date(incident.firstSeenAt.getTime() - nearbyMs) },
    },
    orderBy: { firstSeenAt: "asc" },
    take: 10,
    select: { id: true, title: true, category: true, status: true, firstSeenAt: true },
  });
  const failed = incident.events[0]?.event;
  const successesSince = failed
    ? await transaction.apiEvent.count({
        where: {
          integrationId: incident.integrationId,
          targetKey: targetKey(
            incident.integrationId,
            incident.environment,
            failed.operation,
            failed.endpoint,
          ),
          failureGroupKey: null,
          statusCode: { gte: 200, lt: 400 },
          timestamp: { gt: incident.lastSeenAt },
        },
      })
    : 0;
  return { endpoints, results, related, recovery: { successesSince, needed: recoverySuccesses } };
}
