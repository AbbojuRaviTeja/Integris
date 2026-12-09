"use client";

import { useQuery } from "@tanstack/react-query";

type HealthResponse = { status: "ok" };

async function fetchBackendHealth(): Promise<HealthResponse> {
  const response = await fetch("/api/health", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Backend health request failed with status ${response.status}.`);
  }
  return (await response.json()) as HealthResponse;
}

export function BackendStatus() {
  const health = useQuery({
    queryKey: ["backend-health"],
    queryFn: fetchBackendHealth,
    refetchInterval: 30_000,
  });

  const state = health.isPending ? "checking" : health.isError ? "offline" : "online";
  const label =
    state === "checking" ? "Checking API" : state === "online" ? "API reachable" : "API unavailable";

  return (
    <span aria-live="polite" className={`connection-pill connection-${state}`} title={label}>
      <span className="connection-dot" />
      {label}
    </span>
  );
}
