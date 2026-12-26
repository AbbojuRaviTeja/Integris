"use client";

import { Activity, ArrowRight } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState, PageHeader, SeverityBadge, StatusBadge } from "@/components/ui";
import { useWorkspacePreferences } from "@/components/workspace-preferences";
import { ApiRequestError, fetchDashboardSummary } from "@/lib/api-client";
import type { DashboardSummary } from "@/lib/dashboard-contracts";
import type { TrendRange } from "@/lib/demo-data";
import { failureShare, formatLatency, formatPercent, formatTime, statusLabels } from "@/lib/format";

const rangeLabels: Record<TrendRange, string> = {
  "24h": "Last 24 hours",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
};

const severityLabels = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", CRITICAL: "Critical" } as const;

export function DashboardPage() {
  const [range, setRange] = useState<TrendRange>("24h");
  const { environment } = useWorkspacePreferences();
  const router = useRouter();
  const environmentCode = environment.toUpperCase() as DashboardSummary["environment"];
  const query = useQuery({
    queryKey: ["dashboard-summary", environmentCode, range],
    queryFn: () => fetchDashboardSummary(environmentCode, range),
    refetchInterval: 30_000,
  });

  useEffect(() => {
    if (query.error instanceof ApiRequestError && query.error.status === 401) {
      router.replace("/login");
    }
  }, [router, query.error]);

  return (
    <div className="page-stack">
      <PageHeader
        actions={
          <label className="select-wrap">
            <span className="sr-only">Time range</span>
            <select onChange={(event) => setRange(event.target.value as TrendRange)} value={range}>
              {Object.entries(rangeLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        }
        title="Overview"
      />
      {query.isPending ? (
        <div className="dashboard-loading" role="status">
          <span className="loading-spinner" /> Loading…
        </div>
      ) : query.isError ? (
        <EmptyState
          action={
            <button
              className="button button-secondary"
              onClick={() => void query.refetch()}
              type="button"
            >
              Retry
            </button>
          }
          description={query.error.message}
          title="The overview could not be loaded"
        />
      ) : query.data.integrations.length === 0 ? (
        <GettingStarted environment={environment} />
      ) : (
        <Summary summary={query.data} />
      )}
    </div>
  );
}

function GettingStarted({ environment }: { environment: string }) {
  return (
    <section className="panel getting-started">
      <h2>Nothing is being watched in {environment.toLowerCase()} yet</h2>
      <ol>
        <li>
          <strong>Add an integration</strong> for an API your app calls, such as payments or email.
        </li>
        <li>
          <strong>Create an API key</strong> under <Link href="/settings/api-keys">Settings</Link>.
        </li>
        <li>
          <strong>Send your calls</strong> with the SDK. <Link href="/docs">See how</Link>.
        </li>
      </ol>
      <Link className="button button-primary" href="/integrations/new">
        Add integration
      </Link>
    </section>
  );
}

/** The one thing to look at first, said as a sentence. */
function Problem({ summary }: { summary: DashboardSummary }) {
  // The server lists the worst first.
  const worst = summary.integrations[0];
  if (!worst || (worst.status !== "FAILING" && worst.status !== "DEGRADED")) return null;

  const others =
    summary.metrics.failingIntegrations + summary.metrics.degradedIntegrations - 1;
  const rate = worst.successRatePercent;
  const what =
    rate !== null && rate <= 95
      ? `is failing ${failureShare(rate)} ${rate <= 0.5 ? "call" : "calls"}`
      : worst.status === "FAILING"
        ? "is failing"
        : "needs attention";

  return (
    <Link
      className={`problem-banner problem-${worst.status.toLowerCase()}`}
      href={`/integrations/${worst.id}`}
    >
      <span className="problem-dot" />
      <span>
        <strong>{worst.name}</strong> {what}
        {others > 0 ? `, and ${others} more ${others === 1 ? "needs" : "need"} attention` : ""}
      </span>
      <span className="problem-action">
        View <ArrowRight size={15} />
      </span>
    </Link>
  );
}

function Summary({ summary }: { summary: DashboardSummary }) {
  const { metrics, trend } = summary;
  const points = trend.map((point) => ({
    time: formatTime(point.time),
    errors: point.errorPercent,
    latency: point.p95LatencyMs === null ? null : Math.round(point.p95LatencyMs),
    requests: point.requests,
  }));

  return (
    <>
      <Problem summary={summary} />

      <section aria-label="Totals" className="stat-grid">
        <Stat
          data={points}
          dataKey="errors"
          format={(value) => formatPercent(value)}
          label="Error rate"
          value={formatPercent(metrics.errorRatePercent)}
        />
        <Stat
          data={points}
          dataKey="latency"
          format={(value) => formatLatency(value)}
          label="Slowest 5% take over"
          value={formatLatency(metrics.p95LatencyMs)}
        />
        <Stat
          data={points}
          dataKey="requests"
          format={(value) => value.toLocaleString()}
          label="Calls"
          value={metrics.requestCount.toLocaleString()}
        />
      </section>

      <section className="panel table-panel">
        <div className="section-heading">
          <h2>Integrations</h2>
          <Link className="text-link" href="/integrations">
            View all {metrics.totalIntegrations} <ArrowRight size={14} />
          </Link>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Status</th>
                <th scope="col">Success</th>
                <th scope="col">Average time</th>
              </tr>
            </thead>
            <tbody>
              {summary.integrations.map((integration) => (
                <tr key={integration.id}>
                  <td>
                    <Link className="row-link" href={`/integrations/${integration.id}`}>
                      <strong>{integration.name}</strong>
                      <small>{integration.provider}</small>
                    </Link>
                  </td>
                  <td>
                    <StatusBadge status={statusLabels[integration.status]} />
                  </td>
                  <td className="table-number">{formatPercent(integration.successRatePercent)}</td>
                  <td className="table-number">{formatLatency(integration.averageLatencyMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {summary.incidents.length ? (
        <section className="panel table-panel">
          <div className="section-heading">
            <h2>Open incidents</h2>
            <Link className="text-link" href="/incidents">
              View all <ArrowRight size={14} />
            </Link>
          </div>
          <div className="incident-list">
            {summary.incidents.map((incident) => (
              <Link className="incident-item" href={`/incidents/${incident.id}`} key={incident.id}>
                <span
                  className={`incident-indicator incident-${incident.severity.toLowerCase()}`}
                />
                <span className="incident-copy">
                  <strong>{incident.title}</strong>
                  <span>
                    {incident.integration.name} · last seen {formatTime(incident.lastSeenAt)}
                  </span>
                </span>
                <SeverityBadge severity={severityLabels[incident.severity]} />
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

type Point = { time: string; errors: number | null; latency: number | null; requests: number };

/** A number with a small line showing how it has moved. */
function Stat({
  label,
  value,
  data,
  dataKey,
  format,
}: {
  label: string;
  value: string;
  data: Point[];
  dataKey: "errors" | "latency" | "requests";
  format: (value: number) => string;
}) {
  const measured = data.filter((point) => point[dataKey] !== null);
  return (
    <article className="panel stat">
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {/* One point is not a trend. */}
      {measured.length > 1 ? (
        <div aria-label={`${label} over time`} className="stat-line" role="img">
          <ResponsiveContainer height="100%" width="100%">
            <AreaChart data={measured} margin={{ top: 4, right: 2, bottom: 2, left: 2 }}>
              <XAxis dataKey="time" hide />
              <YAxis domain={[0, "dataMax"]} hide />
              <Tooltip
                contentStyle={{ border: "1px solid #e4e7eb", borderRadius: 8, fontSize: 13 }}
                formatter={(point) => [format(Number(point)), label]}
              />
              <Area
                dataKey={dataKey}
                fill="#147d56"
                fillOpacity={0.08}
                isAnimationActive={false}
                stroke="#147d56"
                strokeWidth={2}
                type="linear"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="stat-line stat-line-empty">
          <Activity aria-hidden="true" size={14} /> Not enough history for a trend yet
        </div>
      )}
    </article>
  );
}
