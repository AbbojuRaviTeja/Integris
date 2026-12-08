"use client";

import { AlertTriangle, ArrowUpRight, Clock3 } from "lucide-react";
import { useMemo, useState } from "react";
import { incidents } from "@/lib/demo-data";

const filters = ["All", "Investigating", "Monitoring", "Resolved"] as const;
type Filter = (typeof filters)[number];

export default function IncidentsPage() {
  const [filter, setFilter] = useState<Filter>("All");
  const visibleIncidents = useMemo(
    () => incidents.filter((incident) => filter === "All" || incident.status === filter),
    [filter],
  );

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <div className="eyebrow">RELIABILITY</div>
          <h1>Incidents</h1>
          <p>Investigate provider failures and track recovery.</p>
        </div>
      </div>
      <div className="demo-notice">
        <div className="demo-notice-icon">
          <AlertTriangle size={16} />
        </div>
        <p>
          <strong>Sample workspace data.</strong> These incidents are illustrative and were not
          detected from live events.
        </p>
      </div>
      <section className="panel list-panel">
        <div className="list-toolbar">
          <div className="filter-tabs" aria-label="Filter incidents">
            {filters.map((item) => (
              <button
                aria-pressed={filter === item}
                className={`filter-tab ${filter === item ? "filter-tab-active" : ""}`}
                key={item}
                onClick={() => setFilter(item)}
              >
                {item}
                {item === "All" ? <span className="filter-count">{incidents.length}</span> : null}
              </button>
            ))}
          </div>
          <span className="table-caption-inline">
            <Clock3 size={14} /> Updated just now
          </span>
        </div>
        <div className="incident-rows">
          {visibleIncidents.map((incident) => (
            <article className="incident-row" key={incident.title}>
              <span className={`incident-indicator incident-${incident.severity.toLowerCase()}`} />
              <div className="incident-row-main">
                <div className="incident-row-title">
                  <h2>{incident.title}</h2>
                  <span className={`severity-badge severity-${incident.severity.toLowerCase()}`}>
                    {incident.severity}
                  </span>
                </div>
                <div className="incident-row-meta">
                  <span>{incident.provider}</span>
                  <i />
                  <span>{incident.events} events</span>
                  <i />
                  <span>Started {incident.started}</span>
                </div>
              </div>
              <span className={`incident-status incident-status-${incident.status.toLowerCase()}`}>
                {incident.status}
              </span>
              <button aria-label={`Open ${incident.title}`} className="icon-button">
                <ArrowUpRight size={16} />
              </button>
            </article>
          ))}
          {visibleIncidents.length === 0 ? (
            <div className="empty-state">
              <AlertTriangle size={20} />
              <strong>No {filter.toLowerCase()} incidents</strong>
              <span>Try another status filter.</span>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
