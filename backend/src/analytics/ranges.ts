/** Time ranges the analytics pages offer, and the width of one point on their charts. */
export const ranges = {
  "1h": { minutes: 60, bucketMinutes: 1 },
  "24h": { minutes: 24 * 60, bucketMinutes: 60 },
  "7d": { minutes: 7 * 24 * 60, bucketMinutes: 6 * 60 },
  "30d": { minutes: 30 * 24 * 60, bucketMinutes: 24 * 60 },
} as const;

export type Range = keyof typeof ranges;

export function percent(part: number, whole: number): number | null {
  return whole === 0 ? null : Number(((part / whole) * 100).toFixed(2));
}

/** ClickHouse gives NaN (read as null) when there was nothing to measure. */
export function milliseconds(value: number | null | undefined): number | null {
  return value === null || value === undefined || Number.isNaN(value) ? null : Math.round(value);
}
