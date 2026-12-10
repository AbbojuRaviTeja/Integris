"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Notice } from "@/components/ui";
import { fetchDetectionSettings, saveDetectionSettings } from "@/lib/product-api";
import type { DetectionSettings } from "@/lib/product-contracts";

/** What counts as a problem for one integration. Blank fields use the default. */
export function DetectionCard({ integrationId }: { integrationId: string }) {
  const queryKey = ["detection", integrationId];
  const query = useQuery({ queryKey, queryFn: () => fetchDetectionSettings(integrationId) });

  return (
    <section className="detail-card detail-card-wide">
      <div className="section-heading">
        <div>
          <h2>Alert limits</h2>
          <p>Choose what counts as a problem. Leave a field blank to use the default.</p>
        </div>
      </div>
      {query.isPending ? <p className="form-help">Loading…</p> : null}
      {query.isError ? <Notice variant="error">{query.error.message}</Notice> : null}
      {query.data ? <DetectionForm integrationId={integrationId} saved={query.data} /> : null}
    </section>
  );
}

const text = (value: number | null | undefined) => (value == null ? "" : String(value));
const number = (value: string) => (value.trim() === "" ? undefined : Number(value));

function DetectionForm({
  integrationId,
  saved,
}: {
  integrationId: string;
  saved: DetectionSettings;
}) {
  const queryClient = useQueryClient();
  const [slow, setSlow] = useState(text(saved.slowCallMs));
  const [ignored, setIgnored] = useState(saved.ignoredStatusCodes?.join(", ") ?? "");
  const [errorPercent, setErrorPercent] = useState(text(saved.errorRate?.percent));
  const [p95, setP95] = useState(text(saved.latency?.thresholdMs));
  const [window, setWindow] = useState(String(saved.errorRate?.windowMinutes ?? 5));
  const [minCalls, setMinCalls] = useState(text(saved.errorRate?.minCalls) || "20");

  const [unusual, setUnusual] = useState(Boolean(saved.anomaly));
  const [importance, setImportance] = useState(saved.importance ?? "normal");

  const save = useMutation({
    mutationFn: () => {
      const windowMinutes = Number(window);
      const calls = Number(minCalls) || 20;
      const codes = ignored
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number);
      const percent = number(errorPercent);
      const threshold = number(p95);
      // Settings this form does not show, such as per-operation ones, are kept.
      const { slowCallMs, ignoredStatusCodes, errorRate, latency, anomaly, ...others } = saved;
      void [slowCallMs, ignoredStatusCodes, errorRate, latency];
      const slowMs = number(slow);
      return saveDetectionSettings(integrationId, {
        ...others,
        importance,
        ...(unusual
          ? {
              anomaly: anomaly ?? {
                periodMinutes: 5,
                sensitivity: 3,
                minPeriods: 12,
                minCalls: 10,
              },
            }
          : {}),
        ...(slowMs === undefined ? {} : { slowCallMs: slowMs }),
        ...(codes.length ? { ignoredStatusCodes: codes } : {}),
        ...(percent === undefined
          ? {}
          : { errorRate: { percent, windowMinutes, minCalls: calls } }),
        ...(threshold === undefined
          ? {}
          : {
              latency: { percentile: 95, thresholdMs: threshold, windowMinutes, minCalls: calls },
            }),
      });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["detection", integrationId] }),
  });

  const field = (
    id: string,
    label: string,
    value: string,
    change: (next: string) => void,
    placeholder: string,
  ) => (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        inputMode="numeric"
        onChange={(event) => change(event.target.value)}
        placeholder={placeholder}
        value={value}
      />
    </div>
  );

  return (
    <form
      className="form-grid"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      {field("slow-call", "A call is slow after (ms)", slow, setSlow, "3000")}
      {field("ignored", "Status codes that are fine", ignored, setIgnored, "e.g. 404")}
      {field("error-rate", "Alert when this % of calls fail", errorPercent, setErrorPercent, "Off")}
      {field("p95", "Alert when 95% of calls are not under (ms)", p95, setP95, "Off")}
      <div className="form-field">
        <label htmlFor="window">Measured over</label>
        <select id="window" onChange={(event) => setWindow(event.target.value)} value={window}>
          <option value="1">1 minute</option>
          <option value="5">5 minutes</option>
          <option value="15">15 minutes</option>
          <option value="60">1 hour</option>
        </select>
      </div>
      {field("min-calls", "Only with at least this many calls", minCalls, setMinCalls, "20")}
      <div className="form-field">
        <label htmlFor="importance">How important is this integration?</label>
        <select
          id="importance"
          onChange={(event) => setImportance(event.target.value as typeof importance)}
          value={importance}
        >
          <option value="low">Low: incidents are less serious</option>
          <option value="normal">Normal</option>
          <option value="critical">Critical: incidents are more serious</option>
        </select>
      </div>
      <label className="checkbox-label form-field-wide">
        <input
          checked={unusual}
          onChange={(event) => setUnusual(event.target.checked)}
          type="checkbox"
        />
        <span>Also alert me when errors, speed or traffic are unusual for this integration</span>
      </label>
      <div className="form-footer form-field-wide">
        <span className="form-footnote" role="status">
          {save.isError ? save.error.message : save.isSuccess ? "Limits saved." : ""}
        </span>
        <button className="button button-primary" disabled={save.isPending} type="submit">
          {save.isPending ? "Saving…" : "Save limits"}
        </button>
      </div>
    </form>
  );
}
