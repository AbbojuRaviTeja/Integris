"use client";

import { ArrowLeft, ArrowUpRight, CheckCircle2, Clock3, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchIncident, updateIncidentStatus } from "@/lib/product-api";
import { incidentStageLabels, type IncidentDetail, type IncidentStage } from "@/lib/product-contracts";
import type { ReactNode } from "react";
import { EmptyState, IncidentStatusBadge, Notice, PageHeader, SeverityBadge } from "@/components/ui";

const statusLabels = incidentStageLabels;
const severityLabels = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", CRITICAL: "Critical" } as const;

function formatTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function IncidentActions({ incident, onUpdate, pending }: {
  incident: IncidentDetail;
  onUpdate: (status: IncidentStage) => void;
  pending: boolean;
}) {
  const { status } = incident;
  const button = (to: IncidentStage, label: string, icon: ReactNode, primary = false) => (
    <button className={`button ${primary ? "button-primary" : "button-secondary"}`} disabled={pending} onClick={() => onUpdate(to)} type="button">
      {icon} {label}
    </button>
  );
  if (status === "RESOLVED") {
    return (
      <div className="detail-heading-actions incident-actions">
        {button("REOPENED", "Reopen incident", <RotateCcw size={14} />)}
      </div>
    );
  }
  return (
    <div className="detail-heading-actions incident-actions">
      {status !== "INVESTIGATING" ? button("INVESTIGATING", "Start investigating", <Clock3 size={14} />) : null}
      {status !== "IDENTIFIED" ? button("IDENTIFIED", "Cause identified", <CheckCircle2 size={14} />) : null}
      {button("RESOLVED", "Resolve incident", <CheckCircle2 size={14} />, true)}
    </div>
  );
}

export function IncidentDetailsPage({ incidentId }: { incidentId: string }) {
  const queryClient = useQueryClient();
  const incidentQuery = useQuery({
    queryKey: ["incident", incidentId],
    queryFn: () => fetchIncident(incidentId),
  });
  const updateStatus = useMutation({
    mutationFn: (status: IncidentStage) =>
      updateIncidentStatus(incidentId, status),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["incident", incidentId] }),
        queryClient.invalidateQueries({ queryKey: ["incidents"] }),
      ]);
    },
  });

  if (incidentQuery.isPending) {
    return <div className="page-stack"><div className="dashboard-loading" role="status">Loading incident…</div></div>;
  }
  if (incidentQuery.isError) {
    return (
      <div className="page-stack">
        <Link className="back-link" href="/incidents"><ArrowLeft size={14} /> Back to incidents</Link>
        <EmptyState
          action={<button className="button button-secondary" onClick={() => void incidentQuery.refetch()} type="button">Retry</button>}
          description={incidentQuery.error.message}
          title="Incident could not be loaded"
        />
      </div>
    );
  }

  const incident = incidentQuery.data;
  return (
    <div className="page-stack">
      <Link className="back-link" href="/incidents"><ArrowLeft size={14} /> Back to incidents</Link>
      <PageHeader
        actions={<IncidentStatusBadge status={statusLabels[incident.status]} />}
        description={`Incident ${incident.id}`}
        eyebrow={`${incident.category.replace(/_/g, " ").toUpperCase()} · ${incident.environment}`}
        title={incident.title}
      />
      <Notice title="Telemetry-detected incident" variant="info">
        This incident was grouped from ingested provider events. Status changes are saved and included in its lifecycle history.
      </Notice>
      {updateStatus.error ? <Notice variant="error">{updateStatus.error.message}</Notice> : null}
      {updateStatus.isSuccess ? <Notice variant="success">Incident status updated.</Notice> : null}
      <IncidentActions incident={incident} onUpdate={(status) => updateStatus.mutate(status)} pending={updateStatus.isPending} />
      <div className="detail-grid">
        <section className="detail-card">
          <h2>Incident overview</h2>
          <p className="detail-description">{incident.description ?? "Grouped from related telemetry events."}</p>
          <dl className="detail-list">
            <div><dt>Severity</dt><dd><SeverityBadge severity={severityLabels[incident.severity]} /></dd></div>
            <div><dt>Category</dt><dd>{incident.category.replace(/_/g, " ")}</dd></div>
            <div><dt>Environment</dt><dd>{incident.environment}</dd></div>
            <div><dt>Events</dt><dd>{incident._count.events}</dd></div>
            <div><dt>First seen</dt><dd>{formatTime(incident.firstSeenAt)}</dd></div>
            <div><dt>Last seen</dt><dd>{formatTime(incident.lastSeenAt)}</dd></div>
            {incident.resolvedAt ? <div><dt>Resolved</dt><dd>{formatTime(incident.resolvedAt)}</dd></div> : null}
          </dl>
          <Link className="related-row related-row-link" href={`/integrations/${incident.integration.id}`}>
            <span>View {incident.integration.name}</span><ArrowUpRight size={14} />
          </Link>
        </section>
        <section className="detail-card">
          <h2>Lifecycle</h2>
          {incident.statusHistory.length ? (
            <ol className="incident-timeline">
              {incident.statusHistory.map((step) => (
                <li key={step.id}>
                  <strong>{step.fromStatus ? `Status changed to ${statusLabels[step.toStatus]}` : "Incident detected"}</strong>
                  <span>{formatTime(step.createdAt)}{step.changedBy ? ` · ${step.changedBy.name}` : ""}</span>
                </li>
              ))}
            </ol>
          ) : <p className="form-footnote">No lifecycle changes have been recorded.</p>}
        </section>
        <section className="detail-card">
          <h2>What happened</h2>
          <dl className="detail-list">
            {incident.summary.results.map((item) => (
              <div key={item.result}><dt>{item.result}</dt><dd>{item.count} {item.count === 1 ? "event" : "events"}</dd></div>
            ))}
          </dl>
          <h2>Affected operations</h2>
          <dl className="detail-list">
            {incident.summary.endpoints.map((item) => (
              <div key={`${item.operation} ${item.endpoint}`}><dt>{item.operation}{item.endpoint ? ` · ${item.endpoint}` : ""}</dt><dd>{item.count}</dd></div>
            ))}
          </dl>
          {incident.status !== "RESOLVED" ? (
            <p className="form-footnote">
              {incident.summary.recovery.successesSince} of {incident.summary.recovery.needed} successful calls needed to resolve by itself have arrived since the last failure.
            </p>
          ) : null}
        </section>
        <section className="detail-card">
          <h2>Happening around the same time</h2>
          {incident.summary.related.length ? (
            <div className="related-list">
              {incident.summary.related.map((other) => (
                <Link className="related-row" href={`/incidents/${other.id}`} key={other.id}>
                  <span>{other.title}</span><span>{statusLabels[other.status]}</span><ArrowUpRight size={14} />
                </Link>
              ))}
            </div>
          ) : <p className="form-footnote">No other incidents on this integration.</p>}
        </section>
        <section className="detail-card detail-card-wide">
          <div className="section-heading"><div><h2>Related event samples</h2><p>Recent telemetry events in this incident.</p></div><span className="code-chip">{incident.events.length} shown</span></div>
          {incident.events.length ? (
            <div className="table-scroll">
              <table className="endpoint-table">
                <thead><tr><th>EVENT ID</th><th>OPERATION</th><th>RESULT</th><th>LATENCY</th><th>TIME</th></tr></thead>
                <tbody>
                  {incident.events.map(({ id, event }) => (
                    <tr key={id}>
                      <td><code>{event.eventId}</code></td><td>{event.operation}</td>
                      <td>{event.statusCode ?? event.errorType ?? "—"}</td>
                      <td>{event.latencyMs == null ? "—" : `${event.latencyMs} ms`}</td>
                      <td>{formatTime(event.timestamp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState description="Events associated with this incident will appear here." title="No event samples" />}
        </section>
      </div>
    </div>
  );
}
