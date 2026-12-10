import type { CanonicalEvent, EventSchemaVersion } from "@integris/event-contracts";
import type { IngestEventDto } from "./events.dto";
import type { DetectedFailure } from "./failure-rules";

export const currentSchemaVersion: EventSchemaVersion = 1;

export type EventContext = {
  organizationId: string;
  integration: { id: string; provider: string };
  failure: DetectedFailure | null;
  /** Used when the sender gave no timestamp. */
  receivedAt: Date;
};

/** Turns a checked event from any supported sender into the one shape Integris works with. */
export function normalizeEvent(
  event: IngestEventDto,
  { organizationId, integration, failure, receivedAt }: EventContext,
): CanonicalEvent {
  return {
    schemaVersion: currentSchemaVersion,
    eventId: event.eventId,
    tenantId: organizationId,
    integrationId: integration.id,
    provider: integration.provider,
    environment: event.environment,
    operation: event.operation.trim(),
    method: event.method?.toUpperCase() ?? null,
    endpoint: event.endpoint ?? null,
    statusCode: event.statusCode ?? null,
    latencyMs: event.latencyMs ?? null,
    errorType: event.errorType ?? null,
    errorCategory: failure?.category ?? null,
    timestamp: (event.timestamp ? new Date(event.timestamp) : receivedAt).toISOString(),
    traceId: event.traceId ?? null,
    sdkVersion: event.sdkVersion ?? null,
    apiVersion: event.apiVersion ?? null,
  };
}
