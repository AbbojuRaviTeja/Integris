/**
 * Plain statistics for "is this unusual?". Nothing is learned or stored: the baseline is
 * worked out from recent history each time.
 */
export type Metric = "error_rate" | "latency" | "volume";

export type Baseline = {
  /** Exponentially weighted moving average: recent values count for more. */
  expected: number;
  /** Standard deviation: how much the value normally wobbles. */
  spread: number;
};

export type Anomaly = {
  direction: "high" | "low";
  expected: number;
  actual: number;
  /** How many spreads away from expected (the z-score). */
  score: number;
};

const smoothing = 0.3;

export function ewma(values: number[]): number {
  return values.reduce((average, value, index) =>
    index === 0 ? value : smoothing * value + (1 - smoothing) * average,
  );
}

export function standardDeviation(values: number[]): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

export function baselineOf(history: number[], metric: Metric): Baseline {
  const expected = ewma(history);
  // A history that never varied would make any difference look infinitely unusual, so the
  // spread has a floor that suits the metric.
  const floor =
    metric === "error_rate"
      ? 0.02
      : metric === "latency"
        ? Math.max(20, expected * 0.1)
        : Math.max(1, Math.sqrt(expected));
  return { expected, spread: Math.max(floor, standardDeviation(history)) };
}

/**
 * A value is an anomaly only if it is both statistically unusual and different enough to
 * matter. `history` is oldest first. Returns null when it is normal.
 */
export function findAnomaly(
  history: number[],
  actual: number,
  metric: Metric,
  sensitivity: number,
): Anomaly | null {
  if (history.length === 0) return null;
  const { expected, spread } = baselineOf(history, metric);
  const score = (actual - expected) / spread;
  if (Math.abs(score) < sensitivity) return null;
  const direction = score > 0 ? "high" : "low";
  const matters =
    metric === "error_rate"
      ? actual - expected >= 0.1
      : metric === "latency"
        ? actual >= expected * 1.5
        : actual >= expected * 2 || actual <= expected * 0.5;
  // Fewer errors or faster answers are not a problem; less traffic can be.
  if (!matters || (direction === "low" && metric !== "volume")) return null;
  return { direction, expected, actual, score: Math.abs(score) };
}
