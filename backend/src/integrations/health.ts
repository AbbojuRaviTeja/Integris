import { IncidentStatus, IntegrationStatus, Prisma } from "../generated/prisma/client";

/** What people are shown. `NO_DATA` means nothing has been heard from the integration yet. */
export type Health = IntegrationStatus | "NO_DATA";

// Fewer calls than this say too little: one failure out of two is not a 50% outage.
const minCalls = 10;
const degradedFailureShare = 0.05;
const failingFailureShare = 0.5;

/**
 * An integration's health, from its incidents (the stored status) and from its calls in
 * the last 24 hours. Either one can make it worse: failures spread across many operations
 * may never open an incident, but they should still not read as "Healthy".
 */
export function integrationHealth(input: {
  status: IntegrationStatus;
  successes: number;
  failures: number;
  openIncident: boolean;
}): Health {
  const { status, successes, failures, openIncident } = input;
  if (status === "DISABLED" || status === "FAILING") return status;

  const calls = successes + failures;
  if (calls >= minCalls) {
    if (failures / calls >= failingFailureShare) return "FAILING";
    if (failures / calls >= degradedFailureShare) return "DEGRADED";
  }
  // A new integration is stored as degraded until its first success.
  if (status === "DEGRADED" && calls === 0 && !openIncident) return "NO_DATA";
  return status;
}

export type RecentCalls = {
  integrationId: string;
  requests: number;
  successes: number;
  failures: number;
  averageLatencyMs: number | null;
};

/** Each integration's calls in the last 24 hours, keyed by integration ID. */
export async function recentCalls(
  transaction: Prisma.TransactionClient,
): Promise<Map<string, RecentCalls>> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const rows = await transaction.$queryRaw<RecentCalls[]>`
    SELECT
      integration_id AS "integrationId",
      COUNT(*)::int AS requests,
      COUNT(*) FILTER (
        WHERE status_code >= 200 AND status_code < 400 AND error_type IS NULL
      )::int AS successes,
      COUNT(*) FILTER (
        WHERE status_code >= 400 OR error_type IS NOT NULL
      )::int AS failures,
      ROUND(AVG(latency_ms))::int AS "averageLatencyMs"
    FROM api_events
    WHERE timestamp >= ${since}
    GROUP BY integration_id
  `;
  return new Map(rows.map((row) => [row.integrationId, row]));
}

/** The IDs of integrations that have an unresolved incident. */
export async function integrationsWithOpenIncidents(
  transaction: Prisma.TransactionClient,
): Promise<Set<string>> {
  const rows = await transaction.incident.groupBy({
    by: ["integrationId"],
    where: { status: { not: IncidentStatus.RESOLVED } },
  });
  return new Set(rows.map((row) => row.integrationId));
}

const worstFirst: Record<Health, number> = {
  FAILING: 0,
  DEGRADED: 1,
  HEALTHY: 2,
  NO_DATA: 3,
  DISABLED: 4,
};

export function compareHealth(
  left: { status: Health; successRatePercent: number | null; name: string },
  right: { status: Health; successRatePercent: number | null; name: string },
): number {
  return (
    worstFirst[left.status] - worstFirst[right.status] ||
    (left.successRatePercent ?? 101) - (right.successRatePercent ?? 101) ||
    left.name.localeCompare(right.name)
  );
}
