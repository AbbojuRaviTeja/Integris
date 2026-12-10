import type { Importance } from "../incidents/lifecycle";

/** What counts as a problem, for one integration. Anything not set uses the default. */
export type ErrorRateRule = { percent: number; windowMinutes: number; minCalls: number };

export type LatencyRule = {
  percentile: 95 | 99;
  thresholdMs: number;
  windowMinutes: number;
  minCalls: number;
};

/** Compare each period with what is normal for the endpoint. See src/anomaly. */
export type AnomalyRule = {
  periodMinutes: number;
  /** How many standard deviations from normal counts as unusual. Lower finds more. */
  sensitivity: number;
  /** Earlier periods needed before anything is judged. */
  minPeriods: number;
  /** Calls a period needs for its error rate and latency to be judged. */
  minCalls: number;
};

/** The settings that can also be changed for a single operation. */
export type OperationRules = {
  slowCallMs?: number;
  ignoredStatusCodes?: number[];
  errorRate?: ErrorRateRule | null;
  latency?: LatencyRule | null;
};

export type DetectionSettings = OperationRules & {
  /** How much this integration matters to you. Changes how serious its incidents are. */
  importance?: Importance;
  /** Successful calls needed, after a quiet spell, before an incident resolves itself. */
  recoverySuccesses?: number;
  /** Minutes within which repeated failures must happen to open an incident. */
  windowMinutes?: number;
  /** Failures of one kind needed to open an incident. Replaces the per-kind defaults. */
  failuresToOpen?: number | null;
  schemaLearningSamples?: number;
  schemaConfirmationSamples?: number;
  anomaly?: AnomalyRule | null;
  operations?: (OperationRules & { operation: string })[];
};

export type Rules = {
  importance: Importance;
  recoverySuccesses: number;
  slowCallMs: number;
  ignoredStatusCodes: number[];
  errorRate: ErrorRateRule | null;
  latency: LatencyRule | null;
  windowMinutes: number;
  failuresToOpen: number | null;
  schemaLearningSamples: number;
  schemaConfirmationSamples: number;
  anomaly: AnomalyRule | null;
};

export const allowedWindowMinutes = [1, 5, 15, 60];

export const defaultRules: Rules = {
  importance: "normal",
  recoverySuccesses: 3,
  slowCallMs: 3000,
  ignoredStatusCodes: [],
  // Rate and percentile rules are off until someone chooses limits that suit their traffic.
  errorRate: null,
  latency: null,
  windowMinutes: 5,
  failuresToOpen: null,
  schemaLearningSamples: 5,
  schemaConfirmationSamples: 3,
  anomaly: null,
};

/** Defaults, then the integration's settings, then those for the operation. */
export function rulesFor(settings: DetectionSettings | undefined, operation: string): Rules {
  const { operations, ...integration } = settings ?? {};
  const wanted = operation.trim().toLowerCase();
  const own = operations?.find((item) => item.operation.trim().toLowerCase() === wanted);
  const merged: Record<string, unknown> = { ...defaultRules };
  for (const layer of [integration, own ?? {}]) {
    for (const [key, value] of Object.entries(layer)) {
      if (value !== undefined && key !== "operation") merged[key] = value;
    }
  }
  return merged as Rules;
}
