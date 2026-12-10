import { openOrTouchIncident } from "../events/incident-state";
import {
  Environment,
  IncidentCategory,
  IncidentSeverity,
  Prisma,
} from "../generated/prisma/client";
import type { Rules } from "./rules";

export type Target = {
  organizationId: string;
  integrationId: string;
  environment: Environment;
  targetKey: string;
  operation: string;
  /** The newest event received for this target. */
  eventId: string;
  timestamp: Date;
};

type WindowStats = { calls: number; failures: number; latency: number | null };

/**
 * Rules about many calls together: too large a share failing, or the slowest being too slow.
 * Returns the IDs of the incidents opened or added to.
 */
export async function checkWindowRules(
  transaction: Prisma.TransactionClient,
  target: Target,
  rules: Rules,
): Promise<string[]> {
  const incidents: string[] = [];
  const { errorRate, latency } = rules;

  if (errorRate) {
    const { calls, failures } = await windowStats(transaction, target, errorRate.windowMinutes, 0);
    const percent = calls ? (failures / calls) * 100 : 0;
    if (calls >= errorRate.minCalls && percent >= errorRate.percent) {
      incidents.push(
        await openOrTouchIncident(transaction, {
          ...target,
          groupKey: `error-rate:${target.targetKey}`,
          category: IncidentCategory.ERROR_RATE,
          severity: percent >= 50 ? IncidentSeverity.CRITICAL : IncidentSeverity.HIGH,
          title: `${target.operation} — high error rate`,
          description:
            `${failures} of ${calls} calls (${Math.round(percent)}%) failed in ` +
            `${minutes(errorRate.windowMinutes)}. The limit is ${errorRate.percent}%.`,
        }),
      );
    }
  }

  if (latency) {
    const stats = await windowStats(
      transaction,
      target,
      latency.windowMinutes,
      latency.percentile / 100,
    );
    if (stats.calls >= latency.minCalls && (stats.latency ?? 0) > latency.thresholdMs) {
      incidents.push(
        await openOrTouchIncident(transaction, {
          ...target,
          groupKey: `latency:${target.targetKey}`,
          category: IncidentCategory.HIGH_LATENCY,
          severity: IncidentSeverity.MEDIUM,
          title: `${target.operation} — slow responses`,
          description:
            `p${latency.percentile} response time was ${Math.round(stats.latency!)} ms over ` +
            `${minutes(latency.windowMinutes)}. The limit is ${latency.thresholdMs} ms.`,
        }),
      );
    }
  }
  return incidents;
}

async function windowStats(
  transaction: Prisma.TransactionClient,
  { integrationId, targetKey, timestamp }: Target,
  windowMinutes: number,
  percentile: number,
): Promise<WindowStats> {
  const since = new Date(timestamp.getTime() - windowMinutes * 60_000);
  // A slow call that otherwise worked is not an error.
  const rows = await transaction.$queryRaw<WindowStats[]>`
    SELECT
      count(*)::int AS calls,
      count(*) FILTER (
        WHERE failure_group_key IS NOT NULL AND error_category IS DISTINCT FROM 'HIGH_LATENCY'
      )::int AS failures,
      percentile_cont(${percentile}::float8) WITHIN GROUP (ORDER BY latency_ms) AS latency
    FROM api_events
    WHERE integration_id = ${integrationId}::uuid
      AND target_key = ${targetKey}
      AND timestamp > ${since}
      AND timestamp <= ${timestamp}`;
  return rows[0] ?? { calls: 0, failures: 0, latency: null };
}

function minutes(count: number): string {
  return count === 1 ? "1 minute" : `${count} minutes`;
}
