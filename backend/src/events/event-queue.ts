import type { IngestEventDto } from "./events.dto";
import type { ApiKeyPrincipal } from "./events.types";

export const eventQueueName = "integris-events";
export const defaultRedisUrl = "redis://localhost:6379";

export const ingestJobName = "ingest";

export type IngestJob = {
  /** Stays the same when a failed batch is replayed. */
  batchId: string;
  apiKey: ApiKeyPrincipal;
  events: IngestEventDto[];
  replay?: boolean;
  /** Links the worker's trace to the request that sent the batch. */
  trace?: Record<string, string>;
};

/**
 * Eight attempts, waiting 1, 2, 4 … 64 seconds in between, so a database restart does not
 * lose events. Jitter shortens each wait by a random amount, up to half, so that jobs which
 * failed together do not all retry together. A job that runs out of attempts stays in
 * Redis until the worker has copied it to the failed batches table.
 */
export const ingestJobOptions = {
  attempts: 8,
  backoff: { type: "exponential", delay: 1000, jitter: 0.5 },
  removeOnComplete: 1000,
  removeOnFail: false,
};

export const recoveryJobName = "recovery";
export const anomalyJobName = "anomaly";

/** Delayed comparison of one finished period with the ones before it. */
export type AnomalyJob = {
  organizationId: string;
  integrationId: string;
  /** Milliseconds since 1970. */
  periodEnd: number;
};

/** Delayed check for incidents that went quiet. */
export type RecoveryJob = {
  organizationId: string;
  integrationId: string;
};
