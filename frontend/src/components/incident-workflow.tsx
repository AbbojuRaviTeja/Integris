"use client";

import { ArrowLeft, ArrowUpRight, CheckCircle2, Clock3, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchIncident, updateIncidentStatus } from "@/lib/product-api";
import type { IncidentDetail } from "@/lib/product-contracts";
import { EmptyState, IncidentStatusBadge, Notice, PageHeader, SeverityBadge } from "@/components/ui";

const statusLabels = {
  OPEN: "Open",
  ACKNOWLEDGED: "Acknowledged",
  MONITORING: "Monitoring",
  RESOLVED: "Resolved",
} as const;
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
  onUpdate: (status: "OPEN" | "ACKNOWLEDGED" | "MONITORING" | "RESOLVED") => void;
  pending: boolean;
}) {
  return (
    <div className="detail-heading-actions incident-actions">
      {incident.status === "OPEN" ? (
        <button className="button button-secondary" disabled={pending} onClick={() => onUpdate("ACKNOWLEDGED")} type="button">
          <CheckCircle2 size={14} /> Acknowledge
        </button>
      ) : null}
      {incident.status === "ACKNOWLEDGED" ? (
        <button className="button button-secondary" disabled={pending} onClick={() => onUpdate("MONITORING")} type="button">
          <Clock3 size={14} /> Move to monitoring
        </button>
      ) : null}
      {incident.status === "MONITORING" ? (
        <button className="button button-secondary" disabled={pending} onClick={() => onUpdate("ACKNOWLEDGED")} type="button">
          <RotateCcw size={14} /> Resume investigation
        </button>
      ) : null}
      {incident.status !== "RESOLVED" ? (
        <button className="button button-primary" disabled={pending} onClick={() => onUpdate("RESOLVED")} type="button">
          <CheckCircle2 size={14} /> Resolve incident
        </button>
      ) : (
        <button className="button button-secondary" disabled={pending} onClick={() => onUpdate("OPEN")} type="button">
          <RotateCcw size={14} /> Reopen incident
        </button>
      )}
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
    mutationFn: (status: "OPEN" | "ACKNOWLEDGED" | "MONITORING" | "RESOLVED") =>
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
