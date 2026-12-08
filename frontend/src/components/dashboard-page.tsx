"use client";

import {
  Activity,
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock3,
  Ellipsis,
  Gauge,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { incidents, integrations, requestTrends, type TrendRange } from "@/lib/demo-data";

const metrics = [
  {
    label: "Total integrations",
    value: "5",
    detail: "Across 4 providers",
    icon: Activity,
    tone: "neutral",
  },
  { label: "Healthy", value: "3", detail: "60% of integrations", icon: Check, tone: "green" },
  {
    label: "Degraded",
    value: "1",
    detail: "Performance impacted",
    icon: AlertCircle,
    tone: "amber",
  },
  {
    label: "Failing",
    value: "1",
    detail: "Provider errors detected",
    icon: AlertCircle,
    tone: "red",
  },
  { label: "Active incidents", value: "2", detail: "Needs your attention", icon: Zap, tone: "red" },
  {
    label: "Error rate",
    value: "0.58%",
    detail: "↓ 0.12% vs. last week",
    icon: Gauge,
    tone: "blue",
  },
  {
    label: "p50 latency",
    value: "184 ms",
    detail: "↓ 12% vs. last week",
    icon: Clock3,
    tone: "blue",
  },
  {
    label: "p95 latency",
    value: "1.24 s",
    detail: "Across monitored APIs",
    icon: Clock3,
    tone: "blue",
  },
];

function StatusBadge({ status }: { status: "Healthy" | "Degraded" | "Failing" }) {
  const className =
    status === "Healthy"
      ? "status-healthy"
      : status === "Degraded"
        ? "status-degraded"
        : "status-failing";
  return (
    <span className={`status-badge ${className}`}>
      <span className="status-dot" />
      {status}
    </span>
  );
}

export function DashboardPage() {
  const [range, setRange] = useState<TrendRange>("24h");
  const trend = requestTrends[range];

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <div className="eyebrow">WORKSPACE SUMMARY</div>
          <h1>Overview</h1>
          <p>Here&apos;s how your API integrations are doing.</p>
        </div>
        <Link className="button button-secondary" href="/integrations">
          <span>Manage integrations</span>
          <ArrowRight size={15} />
        </Link>
      </div>

      <div className="demo-notice">
        <div className="demo-notice-icon">
          <Activity size={16} />
        </div>
        <p>
          <strong>Sample workspace data.</strong> Connect your backend to replace these illustrative
          metrics with live integration telemetry.
        </p>
      </div>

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
            <p>Successful requests and errors over time</p>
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
          <strong>99.42%</strong>
          <span>success rate</span>
          <span className="summary-change">
            <ArrowUpRight size={13} /> 0.8%
          </span>
        </div>
        <div
          aria-label={`Request health trend for the last ${range}`}
          className="chart-wrap"
          role="img"
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={trend} margin={{ top: 8, right: 4, left: -20, bottom: 0 }}>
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
                dataKey="time"
                tickLine={false}
                tick={{ fill: "#929aa5", fontSize: 11 }}
              />
              <YAxis
                axisLine={false}
                domain={[0, 100]}
                tickLine={false}
                tick={{ fill: "#929aa5", fontSize: 11 }}
              />
              <Tooltip
                contentStyle={{
                  border: "1px solid #e8ebef",
                  borderRadius: 9,
                  fontSize: 12,
                  boxShadow: "0 6px 24px #17233012",
                }}
                formatter={(value, name) => [
                  `${value}%`,
                  name === "success" ? "Successful" : "Errors",
                ]}
              />
              <Area
                dataKey="success"
                fill="url(#successFill)"
                name="Successful"
                stroke="#23966a"
                strokeWidth={2.3}
                type="monotone"
              />
              <Area
                dataKey="errors"
                fill="url(#errorFill)"
                name="Errors"
                stroke="#e87973"
                strokeWidth={1.8}
                type="monotone"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div className="chart-footnote">
          Request volume is normalized for display. Sample data only.
        </div>
      </section>

      <div className="dashboard-lower-grid">
        <section className="panel table-panel">
          <div className="section-heading">
            <div>
              <h2>Integration health</h2>
              <p>Current status across your providers</p>
            </div>
            <Link className="text-link" href="/integrations">
              View all <ArrowRight size={14} />
            </Link>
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
                {integrations.slice(0, 4).map((integration) => (
                  <tr key={integration.name}>
                    <td>
                      <div className="integration-name-cell">
                        <span className={`provider-mark provider-${integration.accent}`}>
                          {integration.initials}
                        </span>
                        <span>
                          <strong>{integration.name}</strong>
                          <small>{integration.provider}</small>
                        </span>
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={integration.status} />
                    </td>
                    <td className="table-number">{integration.successRate}</td>
                    <td className="table-number">{integration.latency}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel incidents-panel">
          <div className="section-heading">
            <div>
              <h2>Active incidents</h2>
              <p>Issues that need attention</p>
            </div>
            <Link aria-label="View all incidents" className="icon-button" href="/incidents">
              <Ellipsis size={19} />
            </Link>
          </div>
          <div className="incident-list">
            {incidents.slice(0, 2).map((incident) => (
              <Link className="incident-item" href="/incidents" key={incident.title}>
                <span
                  className={`incident-indicator incident-${incident.severity.toLowerCase()}`}
                />
                <span className="incident-copy">
                  <strong>{incident.title}</strong>
                  <span>
                    {incident.provider} <i /> {incident.started}
                  </span>
                </span>
                <ArrowRight className="incident-arrow" size={15} />
              </Link>
            ))}
          </div>
          <Link className="incident-footer-link" href="/incidents">
            See incident timeline <ArrowRight size={14} />
          </Link>
        </section>
      </div>
    </div>
  );
}
