"use client";

import { useQuery } from "@tanstack/react-query";
import { BarChart3 } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState, PageHeader } from "@/components/ui";
import { useWorkspacePreferences } from "@/components/workspace-preferences";
import { fetchAnalytics, type AnalyticsRange } from "@/lib/analytics-api";

const rangeLabels: Record<AnalyticsRange, string> = {
  "1h": "Last hour",
  "24h": "Last 24 hours",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
};

const percent = (value: number | null) => (value === null ? "No data" : `${value}%`);
const latency = (value: number | null) => (value === null ? "No data" : `${value} ms`);

function timeLabel(time: string, range: AnalyticsRange): string {
  const date = new Date(time);
  return range === "1h" || range === "24h"
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function AnalyticsPage() {
  const [range, setRange] = useState<AnalyticsRange>("24h");
  const { environment } = useWorkspacePreferences();
  const analytics = useQuery({
    queryKey: ["analytics", environment, range],
    queryFn: () => fetchAnalytics(environment.toUpperCase(), range),
    refetchInterval: 30_000,
    retry: false,
  });

  return (
    <div className="page-stack">
      <PageHeader
        actions={
          <label className="select-wrap">
            <span className="sr-only">Time range</span>
            <select
              onChange={(event) => setRange(event.target.value as AnalyticsRange)}
              value={range}
            >
              {Object.entries(rangeLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        }
        description={`Calls in ${environment.toLowerCase()}.`}
        title="Analytics"
      />
      {analytics.isPending ? (
        <div className="dashboard-loading" role="status">
          Loading analytics…
        </div>
      ) : analytics.isError ? (
        <section className="settings-card">
          <EmptyState
            action={
              <button
                className="button button-secondary"
                onClick={() => void analytics.refetch()}
                type="button"
              >
                Retry
              </button>
            }
            description={
              // The server names the setting; most people only need to know what is missing.
              analytics.error.message.includes("CLICKHOUSE_URL")
                ? "Charts need the ClickHouse database, which is not switched on. The README explains how to start it."
                : analytics.error.message
            }
            icon={<BarChart3 size={20} />}
            title="Analytics is not available"
          />
        </section>
      ) : analytics.data.overview.requests === 0 ? (
        <section className="settings-card">
          <EmptyState
            description="Charts appear once your applications send events."
            icon={<BarChart3 size={20} />}
            title="No calls in this period"
          />
        </section>
      ) : (
        <Results data={analytics.data} range={range} />
      )}
    </div>
  );
}

function Results({
  data: { overview, volume, latency: timings, errors, providers, endpoints },
  range,
}: {
  data: Awaited<ReturnType<typeof fetchAnalytics>>;
  range: AnalyticsRange;
}) {
  const totals = [
    ["Requests", overview.requests.toLocaleString(), `${overview.requestsPerMinute} per minute`],
    ["Error rate", percent(overview.errorRatePercent), `${overview.failures} failed`],
    ["p95 latency", latency(overview.p95LatencyMs), `p99 ${latency(overview.p99LatencyMs)}`],
    [
      "Incidents opened",
      String(overview.incidents.opened),
      overview.incidents.averageMinutesToResolve === null
        ? `${overview.incidents.resolved} resolved`
        : `resolved after ${overview.incidents.averageMinutesToResolve} min on average`,
    ],
  ];
  const volumeData = volume.map((point) => ({
    label: timeLabel(point.time, range),
    Successful: point.requests - point.failures,
    Failed: point.failures,
  }));
  const latencyData = timings.map((point) => ({
    label: timeLabel(point.time, range),
    p50: point.p50LatencyMs,
    p95: point.p95LatencyMs,
    p99: point.p99LatencyMs,
  }));

  return (
    <>
      <section aria-label="Totals" className="metric-grid">
        {totals.map(([label, value, detail]) => (
          <article className="panel metric-card" key={label}>
            <span className="metric-label">{label}</span>
            <div className="metric-value">{value}</div>
            <div className="metric-detail">{detail}</div>
          </article>
        ))}
      </section>

      <Chart description="Successful and failed calls" title="Request volume">
        <BarChart data={volumeData}>
          <CartesianGrid stroke="#eef0f3" strokeDasharray="3 5" vertical={false} />
          <XAxis dataKey="label" fontSize={12} />
          <YAxis allowDecimals={false} fontSize={12} />
          <Tooltip />
          <Bar isAnimationActive={false} dataKey="Successful" fill="#29a876" stackId="calls" />
          <Bar isAnimationActive={false} dataKey="Failed" fill="#ef7773" stackId="calls" />
        </BarChart>
      </Chart>

      <Chart
        description="p50 is the typical call; p95 and p99 are the slow ones"
        title="Time taken (ms)"
      >
        <LineChart data={latencyData}>
          <CartesianGrid stroke="#eef0f3" strokeDasharray="3 5" vertical={false} />
          <XAxis dataKey="label" fontSize={12} />
          <YAxis fontSize={12} />
          <Tooltip />
          <Line isAnimationActive={false} dataKey="p50" dot={{ r: 2 }} stroke="#29a876" />
          <Line isAnimationActive={false} dataKey="p95" dot={{ r: 2 }} stroke="#c99128" />
          <Line isAnimationActive={false} dataKey="p99" dot={{ r: 2 }} stroke="#cc625e" />
        </LineChart>
      </Chart>

      <Table
        columns={["Operation", "Integration", "Calls", "Error rate", "p95", "p99"]}
        rows={endpoints.map((item) => [
          item.endpoint ? `${item.operation} (${item.endpoint})` : item.operation,
          item.integration,
          item.requests.toLocaleString(),
          percent(item.errorRatePercent),
          latency(item.p95LatencyMs),
          latency(item.p99LatencyMs),
        ])}
        title="Endpoints, most failures first"
      />
      <Table
        columns={["Provider", "Calls", "Error rate", "p95"]}
        rows={providers.map((item) => [
          item.provider,
          item.requests.toLocaleString(),
          percent(item.errorRatePercent),
          latency(item.p95LatencyMs),
        ])}
        title="Providers"
      />
      <Table
        columns={["Response", "Calls"]}
        rows={[
          ...errors.statusCodes.map((item) => [
            `Status ${item.statusCode}`,
            item.requests.toLocaleString(),
          ]),
          ...errors.errorTypes.map((item) => [item.errorType, item.requests.toLocaleString()]),
        ]}
        title="Status codes and errors"
      />
    </>
  );
}

function Chart({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactElement;
}) {
  return (
    <section className="panel chart-panel analytics-chart">
      <div className="section-heading">
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
      </div>
      <div aria-label={title} className="chart-wrap" role="img">
        <ResponsiveContainer height="100%" width="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </section>
  );
}

function Table({
  title,
  columns,
  rows,
}: {
  title: string;
  columns: string[];
  rows: ReactNode[][];
}) {
  return (
    <section className="panel table-panel">
      <div className="section-heading">
        <h2>{title}</h2>
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                {row.map((cell, column) => (
                  <td key={column}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
