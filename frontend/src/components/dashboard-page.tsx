"use client";

import {
  Activity,
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  Check,
  Clock3,
  Gauge,
  Zap,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState, Notice, PageHeader, SeverityBadge, StatusBadge } from "@/components/ui";
import { useWorkspacePreferences } from "@/components/workspace-preferences";
import { ApiRequestError, fetchDashboardSummary } from "@/lib/api-client";
import type { DashboardSummary } from "@/lib/dashboard-contracts";
import type { TrendRange } from "@/lib/demo-data";

function formatPercent(value: number | null): string {
  return value === null ? "No data" : `${value.toFixed(2)}%`;
}

function formatLatency(value: number | null): string {
  if (value === null) return "No data";
  return value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(2)} s`;
}

function formatBucket(timestamp: string, range: TrendRange): string {
  const date = new Date(timestamp);
  return range === "24h"
    ? new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(date)
    : new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
}

function formatActivityTime(timestamp: string): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

function integrationStatusLabel(status: DashboardSummary["integrations"][number]["status"]) {
  switch (status) {
    case "HEALTHY":
      return "Healthy";
    case "DEGRADED":
      return "Degraded";
    case "FAILING":
      return "Failing";
    case "DISABLED":
      return "Disabled";
  }
}

function incidentStatusLabel(status: DashboardSummary["incidents"][number]["status"]) {
  switch (status) {
    case "OPEN":
      return "Open";
    case "ACKNOWLEDGED":
      return "Acknowledged";
    case "MONITORING":
      return "Monitoring";
    case "RESOLVED":
      return "Resolved";
  }
}

function incidentSeverityLabel(severity: DashboardSummary["incidents"][number]["severity"]) {
  switch (severity) {
    case "LOW":
      return "Low";
    case "MEDIUM":
      return "Medium";
    case "HIGH":
      return "High";
    case "CRITICAL":
      return "Critical";
  }
}

function DashboardLoading() {
  return (
    <div aria-live="polite" className="dashboard-loading" role="status">
      <span className="loading-spinner" />
      Loading organization metrics…
    </div>
  );
}

export function DashboardPage() {
  const [range, setRange] = useState<TrendRange>("24h");
  const { environment } = useWorkspacePreferences();
  const router = useRouter();
  const environmentCode: DashboardSummary["environment"] =
    environment === "Development"
      ? "DEVELOPMENT"
      : environment === "Staging"
        ? "STAGING"
        : "PRODUCTION";
  const summaryQuery = useQuery({
    queryKey: ["dashboard-summary", environmentCode, range],
    queryFn: () => fetchDashboardSummary(environmentCode, range),
    refetchInterval: 30_000,
  });

  useEffect(() => {
    if (summaryQuery.error instanceof ApiRequestError && summaryQuery.error.status === 401) {
      router.replace("/login");
    }
  }, [router, summaryQuery.error]);

  const chartData = useMemo(
    () =>
      (summaryQuery.data?.trend ?? [])
        .filter((point) => point.successPercent !== null || point.errorPercent !== null)
        .map((point) => ({
          ...point,
          label: formatBucket(point.time, range),
        })),
    [range, summaryQuery.data?.trend],
  );

  if (summaryQuery.isPending) {
    return (
      <div className="page-stack">
        <PageHeader
          description="Live organization-wide integration and event metrics."
          eyebrow="WORKSPACE SUMMARY"
          title="Overview"
        />
        <DashboardLoading />
      </div>
    );
  }

  if (summaryQuery.isError) {
    return (
      <div className="page-stack">
        <PageHeader
          description="Live organization-wide integration and event metrics."
          eyebrow="WORKSPACE SUMMARY"
          title="Overview"
        />
        {summaryQuery.error instanceof ApiRequestError && summaryQuery.error.status === 401 ? (
          <Notice title="Sign-in required" variant="warning">
            Your session is missing or expired. Redirecting you to sign in…
          </Notice>
        ) : (
          <EmptyState
            action={
              <button
                className="button button-secondary"
                onClick={() => void summaryQuery.refetch()}
                type="button"
              >
                Retry
              </button>
            }
            description={summaryQuery.error.message}
            title="Dashboard data could not be loaded"
          />
        )}
      </div>
    );
  }

  const summary = summaryQuery.data;
  const metrics = [
    {
      label: "Total integrations",
      value: String(summary.metrics.totalIntegrations),
      detail: `In ${environment.toLowerCase()} environment`,
      icon: Activity,
      tone: "neutral",
    },
    {
      label: "Healthy",
      value: String(summary.metrics.healthyIntegrations),
      detail: "Current integration status",
      icon: Check,
      tone: "green",
    },
    {
      label: "Degraded",
      value: String(summary.metrics.degradedIntegrations),
      detail: "Current integration status",
      icon: AlertCircle,
      tone: "amber",
    },
    {
      label: "Failing",
      value: String(summary.metrics.failingIntegrations),
      detail: "Current integration status",
      icon: AlertCircle,
      tone: "red",
    },
    {
      label: "Active incidents",
      value: String(summary.metrics.activeIncidents),
      detail: "Unresolved incidents",
      icon: Zap,
      tone: "red",
    },
    {
      label: "Error rate",
      value: formatPercent(summary.metrics.errorRatePercent),
      detail:
        summary.metrics.requestCount === 0 ? "No events in this range" : "From recorded API events",
      icon: Gauge,
      tone: "blue",
    },
    {
      label: "p50 latency",
      value: formatLatency(summary.metrics.p50LatencyMs),
      detail: "Recorded event latency",
      icon: Clock3,
      tone: "blue",
    },
    {
      label: "p95 latency",
      value: formatLatency(summary.metrics.p95LatencyMs),
      detail: "Recorded event latency",
      icon: Clock3,
      tone: "blue",
    },
  ];
  const classifiedRequests = summary.trend.reduce(
    (total, point) => total + point.successfulRequests + point.failedRequests,
    0,
  );
  const successCount = summary.trend.reduce((total, point) => total + point.successfulRequests, 0);
  const successRate =
    classifiedRequests === 0
      ? null
      : Number(((successCount / classifiedRequests) * 100).toFixed(2));

  return (
    <div className="page-stack">
      <PageHeader
        actions={
          <Link className="button button-secondary" href="/integrations">
            <span>Manage integrations</span>
            <ArrowRight size={15} />
          </Link>
        }
        description={`Live API data for ${summary.organization.name} in ${environment.toLowerCase()}.`}
        eyebrow="WORKSPACE SUMMARY"
        title="Overview"
      />
      <Notice title="API-backed dashboard" variant="info">
        Integration status and incident counts come from your organization database. Request metrics
        use recorded API events; no telemetry is fabricated when none exists.
      </Notice>

      <section aria-label="Integration metrics" className="metric-grid">
        {metrics.map(({ label, value, detail, icon: Icon, tone }) => (
          <article className="panel metric-card" key={label}>
            <div className="metric-card-top">
              <span className="metric-label">{label}</span>
              <span className={`metric-icon metric-icon-${tone}`}>
                <Icon size={16} strokeWidth={2} />
              </span>
            </div>
            <div className="metric-value">{value}</div>
            <div
              className={`metric-detail ${label === "Active incidents" || label === "Failing" ? "metric-detail-alert" : ""}`}
            >
              {label === "Error rate" || label === "p50 latency" ? (
                <ArrowDownRight size={14} />
              ) : null}
              {detail}
            </div>
          </article>
        ))}
      </section>

      <section className="panel chart-panel">
        <div className="section-heading chart-heading">
          <div>
            <h2>Request health</h2>
            <p>Recorded successful and failed requests over time</p>
          </div>
          <div className="chart-controls">
            <div aria-label="Chart legend" className="chart-legend">
              <span>
                <i className="legend-dot legend-success" />
                Successful
              </span>
              <span>
                <i className="legend-dot legend-error" />
                Errors
              </span>
            </div>
            <label className="select-wrap">
              <span className="sr-only">Chart time range</span>
              <select
                value={range}
                onChange={(event) => setRange(event.target.value as TrendRange)}
              >
                <option value="24h">Last 24 hours</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
              </select>
            </label>
          </div>
        </div>
        <div className="chart-summary">
          <strong>{successRate === null ? "No data" : `${successRate.toFixed(2)}%`}</strong>
          <span>success rate</span>
          <span className="summary-change">
            {summary.metrics.requestCount.toLocaleString()} requests
          </span>
        </div>
        {chartData.length ? (
          <div
            aria-label={`Request health trend for the last ${range}`}
            className="chart-wrap"
            role="img"
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="successFill" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#29a876" stopOpacity={0.17} />
                    <stop offset="95%" stopColor="#29a876" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="errorFill" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#ef7773" stopOpacity={0.13} />
                    <stop offset="95%" stopColor="#ef7773" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#eef0f3" strokeDasharray="3 5" vertical={false} />
                <XAxis
                  axisLine={false}
                  dataKey="label"
                  tickLine={false}
                  tick={{ fill: "#929aa5", fontSize: 11 }}
                />
                <YAxis
                  axisLine={false}
                  domain={[0, 100]}
                  tickLine={false}
                  tick={{ fill: "#929aa5", fontSize: 11 }}
                  unit="%"
                />
                <Tooltip
                  contentStyle={{
                    border: "1px solid #e8ebef",
                    borderRadius: 9,
                    fontSize: 12,
                    boxShadow: "0 6px 24px #17233012",
                  }}
                  formatter={(value, name) => [
                    `${value ?? "—"}%`,
                    name === "successPercent" ? "Successful" : "Errors",
                  ]}
                />
                <Area
                  dataKey="successPercent"
                  fill="url(#successFill)"
                  name="Successful"
                  stroke="#23966a"
                  strokeWidth={2.3}
                  type="monotone"
                />
                <Area
                  dataKey="errorPercent"
                  fill="url(#errorFill)"
                  name="Errors"
                  stroke="#e87973"
                  strokeWidth={1.8}
                  type="monotone"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyState
            description={`No classifiable request events were recorded in the last ${range}.`}
            icon={<Activity size={20} />}
            title="No telemetry yet"
          />
        )}
        <div className="chart-footnote">
          Updated {formatActivityTime(summary.generatedAt)} · Data is queried from the selected
          organization.
        </div>
      </section>

      <div className="dashboard-lower-grid">
        <section className="panel table-panel">
          <div className="section-heading">
            <div>
              <h2>Integration health</h2>
              <p>Current API status for {environment.toLowerCase()}</p>
            </div>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>INTEGRATION</th>
                  <th>STATUS</th>
                  <th>SUCCESS RATE</th>
                  <th>LATENCY</th>
                </tr>
              </thead>
              <tbody>
                {summary.integrations.slice(0, 5).map((integration) => (
                  <tr key={integration.id}>
                    <td>
                      <span className="integration-name-cell">
                        <span className="provider-mark provider-neutral">
                          {integration.provider.slice(0, 2).toUpperCase()}
                        </span>
                        <span>
                          <strong>{integration.name}</strong>
                          <small>{integration.provider}</small>
                        </span>
                      </span>
                    </td>
                    <td>
                      <StatusBadge status={integrationStatusLabel(integration.status)} />
                    </td>
                    <td className="table-number">
                      {formatPercent(integration.successRatePercent)}
                    </td>
                    <td className="table-number">{formatLatency(integration.averageLatencyMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {summary.integrations.length === 0 ? (
              <EmptyState
                description={`No integrations are configured in ${environment.toLowerCase()}. Create an integration to begin recording provider telemetry.`}
                icon={<Activity size={20} />}
                title="No integrations in this environment"
              />
            ) : null}
            {summary.metrics.totalIntegrations > summary.integrations.length ? (
              <p className="form-help">Showing the 5 most recently updated integrations.</p>
            ) : null}
          </div>
        </section>

        <section className="panel incidents-panel">
          <div className="section-heading">
            <div>
              <h2>Active incidents</h2>
              <p>Unresolved incidents in this organization</p>
            </div>
          </div>
          <div className="incident-list">
            {summary.incidents.map((incident) => (
              <div className="incident-item incident-item-static" key={incident.id}>
                <span
                  className={`incident-indicator incident-${incident.severity.toLowerCase()}`}
                />
                <span className="incident-copy">
                  <strong>{incident.title}</strong>
                  <span>
                    {incident.integration.name} <i /> {formatActivityTime(incident.lastSeenAt)}
                  </span>
                </span>
                <span className="incident-item-status">
                  <SeverityBadge severity={incidentSeverityLabel(incident.severity)} />
                  {incidentStatusLabel(incident.status)}
                </span>
              </div>
            ))}
            {summary.incidents.length === 0 ? (
              <EmptyState
                description="There are no unresolved incidents in this environment."
                icon={<Zap size={18} />}
                title="No active incidents"
              />
            ) : null}
          </div>
          {summary.metrics.activeIncidents > summary.incidents.length ? (
            <p className="form-help">Showing the 5 most recently updated incidents.</p>
          ) : null}
        </section>
      </div>
    </div>
  );
}
