"use client";

import { useQuery } from "@tanstack/react-query";

async function fetchBackendHealth(): Promise<{ status: "ok" }> {
  const response = await fetch("/api/health", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Backend health request failed with status ${response.status}.`);
  }
  return (await response.json()) as { status: "ok" };
}

/** Says nothing while the server answers; speaks up when it does not. */
export function BackendStatus() {
  const health = useQuery({
    queryKey: ["backend-health"],
    queryFn: fetchBackendHealth,
    refetchInterval: 30_000,
  });

  if (!health.isError) return null;
  return (
    <span aria-live="polite" className="connection-pill connection-offline">
      <span className="connection-dot" />
      Server unreachable
    </span>
  );
}
