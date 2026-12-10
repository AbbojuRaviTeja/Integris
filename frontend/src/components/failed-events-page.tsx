"use client";

import { Inbox, RotateCcw } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { EmptyState, Notice, PageHeader } from "@/components/ui";
import { fetchFailedBatches, replayFailedBatch } from "@/lib/product-api";

const statusLabels = {
  FAILED: "Failed",
  REPLAYING: "Replaying…",
  REPLAYED: "Replayed",
} as const;

export function FailedEventsPage() {
  const queryClient = useQueryClient();
  const batches = useQuery({
    queryKey: ["failed-events"],
    queryFn: fetchFailedBatches,
    // A replay finishes in the background, so look again until it has.
    refetchInterval: (query) =>
      query.state.data?.some((batch) => batch.status === "REPLAYING") ? 2000 : false,
  });
  const replay = useMutation({
    mutationFn: replayFailedBatch,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["failed-events"] }),
  });

  return (
    <div className="page-stack">
      <PageHeader
        description="Events Integris accepted but could not process. Fix the cause, then replay them."
        eyebrow="DEVELOPER TOOLS"
        title="Failed events"
      />
      {replay.isError ? (
        <Notice title="Replay failed" variant="error">
          {replay.error.message}
        </Notice>
      ) : null}
      {batches.isPending ? (
        <div className="dashboard-loading" role="status">
          Loading failed events…
        </div>
      ) : batches.isError ? (
        <EmptyState
          action={
            <button
              className="button button-secondary"
              onClick={() => void batches.refetch()}
              type="button"
            >
              Retry
            </button>
          }
          description={batches.error.message}
          title="Failed events could not be loaded"
        />
      ) : batches.data.length === 0 ? (
        <section className="settings-card">
          <EmptyState
            description="Batches that cannot be processed will appear here."
            icon={<Inbox size={20} />}
            title="Nothing has failed"
          />
        </section>
      ) : (
        <section className="settings-card">
          <div className="api-key-list">
            {batches.data.map((batch) => (
              <div className="api-key-row" key={batch.id}>
                <div className="api-key-main">
                  <strong>{batch.reason}</strong>
                  <span className="api-key-scopes">
                    {batch.eventCount} {batch.eventCount === 1 ? "event" : "events"} ·{" "}
                    {batch.attempts} {batch.attempts === 1 ? "attempt" : "attempts"}
                    {batch.replayCount ? ` · replayed ${batch.replayCount}×` : ""}
                  </span>
                </div>
                <span className="api-key-meta">{new Date(batch.failedAt).toLocaleString()}</span>
                <span className={`api-key-meta ${batch.status === "FAILED" ? "key-revoked" : ""}`}>
                  {statusLabels[batch.status]}
                </span>
                {batch.status === "FAILED" ? (
                  <button
                    className="button button-secondary"
                    disabled={replay.isPending}
                    onClick={() => replay.mutate(batch.id)}
                    type="button"
                  >
                    <RotateCcw size={14} /> Replay
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
