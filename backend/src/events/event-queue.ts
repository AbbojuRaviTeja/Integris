import type { IngestEventDto } from "./events.dto";
import type { ApiKeyPrincipal } from "./events.types";

export const eventQueueName = "integris-events";
export const defaultRedisUrl = "redis://localhost:6379";

export type IngestJob = {
  apiKey: ApiKeyPrincipal;
  events: IngestEventDto[];
};

export const recoveryJobName = "recovery";

/** Delayed check for incidents that went quiet. */
export type RecoveryJob = {
  organizationId: string;
  integrationId: string;
};
