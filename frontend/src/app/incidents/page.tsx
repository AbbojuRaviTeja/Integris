"use client";

import { AlertTriangle, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  EmptyState,
  IncidentStatusBadge,
  PageHeader,
  Pagination,
  SeverityBadge,
} from "@/components/ui";
import { fetchIncidents } from "@/lib/product-api";
import { formatTime, words } from "@/lib/format";
import { incidentStageLabels, type IncidentRecord } from "@/lib/product-contracts";

const statuses = ["All", "DETECTED", "INVESTIGATING", "IDENTIFIED", "RESOLVED", "REOPENED"] as const;
const pageSize = 10;

const statusLabels = incidentStageLabels;

const severityLabels = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  CRITICAL: "Critical",
} as const;
const emptyIncidents: IncidentRecord[] = [];

export default function IncidentsPage() {
  const incidentsQuery = useQuery({
    queryKey: ["incidents"],
    queryFn: fetchIncidents,
    refetchInterval: 30_000,
  });
  const [status, setStatus] = useState<(typeof statuses)[number]>("All");
  const [severity, setSeverity] = useState("All");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const incidents = incidentsQuery.data ?? emptyIncidents;

  const visibleIncidents = useMemo(() => {
    const query = search.trim().toLowerCase();
    return incidents
      .filter((incident) => {
        const statusMatches = status === "All" || incident.status === status;
        const severityMatches = severity === "All" || incident.severity === severity;
        const queryMatches =
          query.length === 0 ||
          `${incident.title} ${incident.integration.name} ${incident.category}`.toLowerCase().includes(query);
        return statusMatches && severityMatches && queryMatches;
      })
      .sort((left, right) => right.lastSeenAt.localeCompare(left.lastSeenAt));
  }, [incidents, search, severity, status]);

  const pageCount = Math.max(1, Math.ceil(visibleIncidents.length / pageSize));
  const pageIncidents = visibleIncidents.slice((page - 1) * pageSize, page * pageSize);

  if (incidentsQuery.isPending) {
    return <div className="page-stack"><div className="dashboard-loading" role="status">Loading incidents…</div></div>;
  }
  if (incidentsQuery.isError) {
    return (
      <div className="page-stack">
        <PageHeader title="Incidents" />
        <EmptyState
          title="Incidents could not be loaded"
          description={incidentsQuery.error.message}
          action={<button className="button button-secondary" onClick={() => void incidentsQuery.refetch()} type="button">Retry</button>}
        />
      </div>
    );
  }

  return (
    <div className="page-stack">
      <PageHeader description="Problems that were found, and what happened to them." title="Incidents" />
      <section aria-label="Incident list" className="panel list-panel">
        <div className="list-toolbar">
          <div aria-label="Filter incidents by status" className="filter-tabs" role="group">
            {statuses.filter((item) => item === "All" || item === status || incidents.some((incident) => incident.status === item)).map((item) => {
              const count = item === "All"
                ? incidents.length
                : incidents.filter((incident) => incident.status === item).length;
              return (
                <button
                  aria-pressed={status === item}
                  className={`filter-tab ${status === item ? "filter-tab-active" : ""}`}
                  key={item}
                  onClick={() => { setStatus(item); setPage(1); }}
                  type="button"
                >
                  {item === "All" ? "All" : statusLabels[item]}<span className="filter-count">{count}</span>
                </button>
              );
            })}
          </div>
          <div className="list-controls">
            <label className="sr-only" htmlFor="incident-severity">Severity</label>
            <select id="incident-severity" onChange={(event) => { setSeverity(event.target.value); setPage(1); }} value={severity}>
              <option value="All">All severities</option>
              <option value="CRITICAL">Critical</option><option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option><option value="LOW">Low</option>
            </select>
            <label className="search-field">
              <Search aria-hidden="true" size={15} />
              <span className="sr-only">Search incidents</span>
              <input onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search" value={search} />
            </label>
          </div>
        </div>
        {pageIncidents.length > 0 ? (
          <div className="incident-rows">
            {pageIncidents.map((incident: IncidentRecord) => (
              <article className="incident-row" key={incident.id}>
                <span className={`incident-indicator incident-${incident.severity.toLowerCase()}`} />
                <Link className="incident-row-main incident-row-link" href={`/incidents/${incident.id}`}>
                  <div className="incident-row-title">
                    <h2>{incident.title}</h2><SeverityBadge severity={severityLabels[incident.severity]} />
                  </div>
                  <div className="incident-row-meta">
                    <span>{incident.integration.name}</span><i /><span>{words(incident.category)}</span>
                    <i /><span>{incident._count.events} {incident._count.events === 1 ? "call" : "calls"}</span><i /><span>Last seen {formatTime(incident.lastSeenAt)}</span>
                  </div>
                </Link>
                <IncidentStatusBadge status={statusLabels[incident.status]} />
              </article>
            ))}
          </div>
        ) : (
          <EmptyState
            description={incidents.length === 0 ? "When calls start failing or slowing down, it shows up here." : "Try another status, severity, or search term."}
            icon={<AlertTriangle size={20} />}
            title={incidents.length === 0 ? "No incidents yet" : "No matching incidents"}
          />
        )}
        {pageCount > 1 ? (
          <div className="list-footer">
            <span className="table-caption">{visibleIncidents.length} incidents</span>
            <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />
          </div>
        ) : null}
      </section>
    </div>
  );
}
