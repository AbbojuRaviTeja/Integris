// One place for how numbers, times and statuses read.

export const statusLabels = {
  HEALTHY: "Healthy",
  DEGRADED: "Degraded",
  FAILING: "Failing",
  DISABLED: "Disabled",
  NO_DATA: "No data",
} as const;

export const environmentLabels = {
  DEVELOPMENT: "Development",
  STAGING: "Staging",
  PRODUCTION: "Production",
} as const;

export function formatPercent(value: number | null | undefined): string {
  return value == null ? "—" : `${Number(value.toFixed(1))}%`;
}

export function formatLatency(value: number | null | undefined): string {
  if (value == null) return "—";
  return value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(1)} s`;
}

export function formatTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

/** "1 in 4" for a 75% success rate. */
export function failureShare(successRatePercent: number): string {
  const failing = 100 - successRatePercent;
  if (failing >= 99.5) return "every";
  if (failing > 50) return `${Math.round(failing / 10)} in 10`;
  return `1 in ${Math.round(100 / failing)}`;
}

/** A category such as SERVER_ERROR as words: "Server error". */
export function words(value: string): string {
  const text = value.replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
