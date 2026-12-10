import type { CanonicalEvent } from "@integris/event-contracts";

/** Analytics is on when a ClickHouse address is configured. */
export function analyticsEnabled(): boolean {
  return Boolean(process.env.CLICKHOUSE_URL);
}

/** One row of the ClickHouse events table: only what the charts need. */
export type AnalyticsEvent = {
  organization_id: string;
  integration_id: string;
  event_id: string;
  environment: string;
  provider: string;
  operation: string;
  endpoint: string;
  method: string;
  /** 0 when the call got no response. */
  status_code: number;
  error_type: string;
  failed: 0 | 1;
  succeeded: 0 | 1;
  latency_ms: number | null;
  /**
   * UTC, as "2026-12-10 18:44:05.123". A number of milliseconds would be read as a date
   * far in the future, and the row silently thrown away.
   */
  timestamp: string;
};

export function toAnalyticsEvent(event: CanonicalEvent): AnalyticsEvent {
  const status = event.statusCode ?? 0;
  // The same meaning of failure and success as the dashboard.
  const failed = status >= 400 || event.errorType !== null;
  return {
    organization_id: event.tenantId,
    integration_id: event.integrationId,
    event_id: event.eventId,
    environment: event.environment,
    provider: event.provider,
    operation: event.operation,
    endpoint: event.endpoint ?? "",
    method: event.method ?? "",
    status_code: status,
    error_type: event.errorType ?? "",
    failed: failed ? 1 : 0,
    succeeded: !failed && status >= 200 && status < 400 ? 1 : 0,
    latency_ms: event.latencyMs,
    timestamp: new Date(event.timestamp).toISOString().replace("T", " ").replace("Z", ""),
  };
}
