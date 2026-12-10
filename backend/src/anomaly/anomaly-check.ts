import {
  IncidentCategory,
  IncidentSeverity,
  IncidentStatus,
  Prisma,
} from "../generated/prisma/client";
import { rulesFor, type AnomalyRule, type DetectionSettings } from "../detection/rules";
import { lockIncidentGroup, openOrTouchIncident } from "../events/incident-state";
import { announceIncident } from "../kafka/outbox";
import { findAnomaly, type Anomaly, type Metric } from "./statistics";

/** How many earlier periods the baseline is worked out from, at most. */
const historyPeriods = 48;

type Period = { index: number; calls: number; failures: number; latency: number | null };

type Target = {
  target_key: string;
  operation: string;
  environment: "DEVELOPMENT" | "STAGING" | "PRODUCTION";
  event_id: string;
};

/**
 * Looks at the period that ended at `periodEnd` for every endpoint of an integration, and
 * compares it with the periods before. Returns what it opened and resolved, and whether the
 * integration has had traffic recently enough to be worth checking again.
 */
export async function checkAnomalies(
  transaction: Prisma.TransactionClient,
  organizationId: string,
  integrationId: string,
  periodEnd: Date,
): Promise<{ opened: string[]; resolved: string[]; periodMinutes: number | null }> {
  const nothing = { opened: [], resolved: [], periodMinutes: null };
  const integration = await transaction.integration.findUnique({
    where: { id: integrationId },
    select: { monitoringEnabled: true, detectionSettings: { select: { settings: true } } },
  });
  const settings = integration?.detectionSettings?.settings as DetectionSettings | undefined;
  const rule = rulesFor(settings, "").anomaly;
  if (!integration?.monitoringEnabled || !rule) return nothing;

  const size = rule.periodMinutes * 60_000;
  const current = Math.floor(periodEnd.getTime() / size) - 1;
  const from = new Date((current - historyPeriods) * size);
  const targets = await transaction.$queryRaw<Target[]>`
    SELECT DISTINCT ON (target_key) target_key, operation, environment, event_id
    FROM api_events
    WHERE integration_id = ${integrationId}::uuid
      AND timestamp >= ${from} AND timestamp < ${periodEnd}
    ORDER BY target_key, timestamp DESC`;

  const opened: string[] = [];
  const resolved: string[] = [];
  let recentTraffic = false;
  // In a fixed order, so two workers cannot wait for each other's locks.
  for (const target of targets) {
    const periods = await readPeriods(
      transaction,
      integrationId,
      target.target_key,
      size,
      from,
      periodEnd,
    );
    if (periods.some((period) => period.index >= current - 2)) recentTraffic = true;
    for (const finding of evaluate(periods, current, rule)) {
      const groupKey = `anomaly:${finding.metric}:${target.target_key}`;
      if (finding.anomaly) {
        opened.push(
          await openOrTouchIncident(transaction, {
            organizationId,
            integrationId,
            environment: target.environment,
            groupKey,
            category: IncidentCategory.ANOMALY,
            severity: severityOf(finding.metric, finding.anomaly, rule),
            title: `${target.operation} — ${titles[finding.metric][finding.anomaly.direction]}`,
            description: explain(finding.metric, finding.anomaly, rule),
            eventId: target.event_id,
            timestamp: periodEnd,
          }),
        );
      } else {
        const id = await resolveAnomaly(
          transaction,
          organizationId,
          integrationId,
          target.environment,
          groupKey,
          periodEnd,
        );
        if (id) resolved.push(id);
      }
    }
  }
  return { opened, resolved, periodMinutes: recentTraffic ? rule.periodMinutes : null };
}

async function readPeriods(
  transaction: Prisma.TransactionClient,
  integrationId: string,
  targetKey: string,
  size: number,
  from: Date,
  to: Date,
): Promise<Period[]> {
  const seconds = size / 1000;
  return transaction.$queryRaw<Period[]>`
    SELECT
      floor(extract(epoch FROM timestamp) / ${seconds}::int)::int AS index,
      count(*)::int AS calls,
      count(*) FILTER (
        WHERE failure_group_key IS NOT NULL AND error_category IS DISTINCT FROM 'HIGH_LATENCY'
      )::int AS failures,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) AS latency
    FROM api_events
    WHERE integration_id = ${integrationId}::uuid
      AND target_key = ${targetKey}
      AND timestamp >= ${from} AND timestamp < ${to}
    GROUP BY 1
    ORDER BY 1`;
}

/**
 * One finding per metric that has enough data to judge. A metric with too little data is
 * left out, so quiet endpoints neither raise nor resolve anything.
 */
export function evaluate(
  periods: Period[],
  current: number,
  rule: AnomalyRule,
): { metric: Metric; anomaly: Anomaly | null }[] {
  const byIndex = new Map(periods.map((period) => [period.index, period]));
  const now = byIndex.get(current);
  const earlier = periods.filter((period) => period.index < current);
  const findings: { metric: Metric; anomaly: Anomaly | null }[] = [];

  // Rates and latency mean little in a period with only a few calls.
  const busy = earlier.filter((period) => period.calls >= rule.minCalls);
  if (now && now.calls >= rule.minCalls && busy.length >= rule.minPeriods) {
    findings.push({
      metric: "error_rate",
      anomaly: findAnomaly(
        busy.map((period) => period.failures / period.calls),
        now.failures / now.calls,
        "error_rate",
        rule.sensitivity,
      ),
    });
    const timed = busy.filter((period) => period.latency !== null);
    if (now.latency !== null && timed.length >= rule.minPeriods) {
      findings.push({
        metric: "latency",
        anomaly: findAnomaly(
          timed.map((period) => period.latency!),
          now.latency,
          "latency",
          rule.sensitivity,
        ),
      });
    }
  }

  // For volume, a period with no calls is a real zero.
  const first = earlier[0]?.index;
  if (first !== undefined && current - first >= rule.minPeriods) {
    const counts = Array.from(
      { length: current - first },
      (_, offset) => byIndex.get(first + offset)?.calls ?? 0,
    );
    const anomaly = findAnomaly(counts, now?.calls ?? 0, "volume", rule.sensitivity);
    const typical = anomaly?.expected ?? counts.reduce((a, b) => a + b, 0) / counts.length;
    if (typical >= rule.minCalls) findings.push({ metric: "volume", anomaly });
  }
  return findings;
}

/** An anomaly incident is over as soon as a later period is back to normal. */
async function resolveAnomaly(
  transaction: Prisma.TransactionClient,
  organizationId: string,
  integrationId: string,
  environment: Target["environment"],
  groupKey: string,
  periodEnd: Date,
): Promise<string | null> {
  await lockIncidentGroup(transaction, organizationId, integrationId, environment, groupKey);
  const open = await transaction.incident.findFirst({
    where: {
      integrationId,
      environment,
      groupKey,
      status: { not: IncidentStatus.RESOLVED },
      lastSeenAt: { lt: periodEnd },
    },
    select: { id: true, status: true },
  });
  if (!open) return null;
  await transaction.incident.update({
    where: { id: open.id },
    data: { status: IncidentStatus.RESOLVED, resolvedAt: new Date() },
  });
  await transaction.incidentStatusHistory.create({
    data: {
      organizationId,
      incidentId: open.id,
      fromStatus: open.status,
      toStatus: IncidentStatus.RESOLVED,
    },
  });
  await announceIncident(transaction, open.id, "resolved");
  return open.id;
}

const titles: Record<Metric, Record<Anomaly["direction"], string>> = {
  error_rate: { high: "unusual number of errors", low: "unusually few errors" },
  latency: { high: "unusually slow", low: "unusually fast" },
  volume: { high: "unusual traffic spike", low: "unusual drop in traffic" },
};

function severityOf(metric: Metric, anomaly: Anomaly, rule: AnomalyRule): IncidentSeverity {
  if (metric === "error_rate" && anomaly.actual >= 0.5) return IncidentSeverity.CRITICAL;
  if (metric === "volume" && anomaly.direction === "high") return IncidentSeverity.LOW;
  return anomaly.score >= rule.sensitivity * 2 ? IncidentSeverity.HIGH : IncidentSeverity.MEDIUM;
}

function explain(metric: Metric, { expected, actual }: Anomaly, rule: AnomalyRule): string {
  const value = (number: number) =>
    metric === "error_rate"
      ? `${Math.round(number * 100)}% of calls failing`
      : metric === "latency"
        ? `a p95 response time of ${Math.round(number)} ms`
        : `${Math.round(number)} calls`;
  const period = rule.periodMinutes === 1 ? "minute" : `${rule.periodMinutes} minutes`;
  return `Normally about ${value(expected)} per ${period}; the last ${period} had ${value(actual)}.`;
}
