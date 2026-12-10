import { createHash } from "node:crypto";
import { Environment, IncidentCategory, IncidentSeverity } from "../generated/prisma/client";
import { defaultRules, type Rules } from "../detection/rules";
import type { IngestEventDto } from "./events.dto";

/** Failures must reach their threshold within this window to open an incident. */
export const failureWindowMs = 5 * 60 * 1000;

/** An incident resolves after this long without failures, once a call has succeeded. */
export const recoveryQuietMs = 10 * 60 * 1000;

/** How many failures of a kind open an incident. */
export const failureThresholds: Record<IncidentCategory, number> = {
  // Repeated attempts matter; a single mistyped password does not.
  AUTHENTICATION: 5,
  PERMISSION: 5,
  // One of these can be a blip, but a few mean the provider is unreachable.
  TIMEOUT: 3,
  PROVIDER_SERVER_ERROR: 3,
  CONNECTION: 3,
  DNS: 3,
  TLS: 3,
  // Occasional ones are normal.
  RATE_LIMIT: 5,
  HIGH_LATENCY: 5,
  UNEXPECTED_STATUS: 5,
  UNKNOWN: 5,
  // Not found by counting failures; see schemas/observe-response.ts and
  // detection/window-rules.ts.
  SCHEMA_CHANGE: 1,
  ERROR_RATE: 1,
  ANOMALY: 1,
};

export type DetectedFailure = {
  category: IncidentCategory;
  severity: IncidentSeverity;
  title: string;
  description: string;
  groupKey: string;
};

function hashParts(parts: string[]): string {
  return createHash("sha256").update(parts.join(":")).digest("hex");
}

/** Identifies the thing being called, so successes can be matched to earlier failures. */
export function targetKey(
  integrationId: string,
  environment: Environment,
  operation: string,
  endpoint: string | null | undefined,
): string {
  return hashParts([
    integrationId,
    environment,
    operation.trim().toLowerCase(),
    (endpoint ?? operation).trim().toLowerCase(),
  ]);
}

export function detectFailure(
  event: IngestEventDto,
  integrationId: string,
  rules: Pick<Rules, "slowCallMs" | "ignoredStatusCodes"> = defaultRules,
): DetectedFailure | null {
  const errorType = (event.errorType ?? "").toUpperCase();
  const status = event.statusCode;
  // A status the workspace expects, such as 404 for "no such customer", is not a failure.
  if (status !== undefined && !errorType && rules.ignoredStatusCodes.includes(status)) {
    return null;
  }
  let category: IncidentCategory | null = null;
  let severity: IncidentSeverity = IncidentSeverity.MEDIUM;

  if (status === 401 || /AUTHENTICATION|UNAUTHORIZED|CREDENTIAL/.test(errorType)) {
    category = IncidentCategory.AUTHENTICATION;
    severity = IncidentSeverity.HIGH;
  } else if (status === 403 || /PERMISSION|FORBIDDEN/.test(errorType)) {
    category = IncidentCategory.PERMISSION;
    severity = IncidentSeverity.HIGH;
  } else if (status === 429 || /RATE.?LIMIT/.test(errorType)) {
    category = IncidentCategory.RATE_LIMIT;
  } else if (/TIMEOUT/.test(errorType)) {
    category = IncidentCategory.TIMEOUT;
    severity = IncidentSeverity.HIGH;
  } else if (/DNS/.test(errorType)) {
    category = IncidentCategory.DNS;
    severity = IncidentSeverity.HIGH;
  } else if (/TLS|CERTIFICATE/.test(errorType)) {
    category = IncidentCategory.TLS;
    severity = IncidentSeverity.HIGH;
  } else if (/CONNECTION|ECONN/.test(errorType)) {
    category = IncidentCategory.CONNECTION;
    severity = IncidentSeverity.HIGH;
  } else if (status !== undefined && status >= 500) {
    category = IncidentCategory.PROVIDER_SERVER_ERROR;
    severity = IncidentSeverity.HIGH;
  } else if (event.latencyMs !== undefined && event.latencyMs >= rules.slowCallMs) {
    category = IncidentCategory.HIGH_LATENCY;
  } else if (status !== undefined && status >= 400) {
    category = IncidentCategory.UNEXPECTED_STATUS;
  } else if (errorType) {
    category = IncidentCategory.UNKNOWN;
  }

  if (!category) {
    return null;
  }
  const endpoint = event.endpoint ?? event.operation;
  const groupKey = hashParts([
    integrationId,
    event.environment,
    category,
    event.operation.trim().toLowerCase(),
    endpoint.trim().toLowerCase(),
  ]);
  const label = category.toLowerCase().replace(/_/g, " ");
  const statusText = status === undefined ? "" : ` (HTTP ${status})`;
  return {
    category,
    severity,
    title: `${event.operation.trim()} — ${label}`,
    description: `Detected repeated ${label}${statusText} on ${endpoint}.`,
    groupKey,
  };
}

/** True when `required` of the sorted timestamps fall within one failure window. */
export function reachesThreshold(
  sortedTimes: Date[],
  required: number,
  windowMs = failureWindowMs,
): boolean {
  return sortedTimes.some((start, index) => {
    const last = sortedTimes[index + required - 1];
    return last !== undefined && last.getTime() - start.getTime() <= windowMs;
  });
}
