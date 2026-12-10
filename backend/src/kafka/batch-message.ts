import { randomUUID } from "node:crypto";
import type { IngestJob } from "../events/event-queue";
import type { IngestEventDto } from "../events/events.dto";
import type { ApiKeyPrincipal } from "../events/events.types";
import type { OutgoingMessage } from "./kafka.service";

/**
 * All events of one integration go to one partition, so they are processed in the order
 * they arrived.
 */
export function partitionKey(organizationId: string, integrationId: string): string {
  return `${organizationId}:${integrationId}`;
}

export function batchMessage(job: IngestJob): OutgoingMessage {
  return {
    key: partitionKey(job.apiKey.organizationId, job.events[0]?.integrationId ?? ""),
    value: JSON.stringify(job),
  };
}

/** One batch per integration in a request, because each has its own partition key. */
export function batchesByIntegration(
  apiKey: ApiKeyPrincipal,
  events: IngestEventDto[],
): IngestJob[] {
  const groups = new Map<string, IngestEventDto[]>();
  for (const event of events) {
    const group = groups.get(event.integrationId);
    if (group) group.push(event);
    else groups.set(event.integrationId, [event]);
  }
  return [...groups.values()].map((group) => ({ batchId: randomUUID(), apiKey, events: group }));
}

/** Returns null for anything that is not a batch of events. */
export function parseBatch(value: string): IngestJob | null {
  try {
    const job = JSON.parse(value) as Partial<IngestJob> | null;
    return job?.batchId && job.apiKey?.organizationId && Array.isArray(job.events)
      ? (job as IngestJob)
      : null;
  } catch {
    return null;
  }
}
