/**
 * The shape of an Integris event. Types only: nothing here exists at run time.
 *
 * Changing it safely:
 * - A new optional field keeps the same schema version, so older senders keep working.
 * - Removing a field, renaming it or changing its meaning needs a new version, and the API
 *   must keep accepting the old one.
 * - The API rejects fields it does not know, so deploy the API before the SDK that sends them.
 */

export type EventSchemaVersion = 1;

export type EventEnvironment = "DEVELOPMENT" | "STAGING" | "PRODUCTION";

export type ShapeType = "object" | "array" | "string" | "number" | "boolean" | "null";

/**
 * The field names and types of a response, never its values. A small part of JSON Schema.
 */
export interface ResponseShape {
  type: ShapeType | ShapeType[];
  properties?: Record<string, ResponseShape>;
  required?: string[];
  items?: ResponseShape;
}

/** One call to a third-party API, as a sender reports it to `POST /v1/events/ingest`. */
export interface IncomingEvent {
  /** Version of this shape. Senders that leave it out are treated as version 1. */
  schemaVersion?: number;
  /** Chosen by the sender. Sending the same ID again is ignored. */
  eventId: string;
  integrationId: string;
  environment: EventEnvironment;
  operation: string;
  method?: string;
  endpoint?: string;
  statusCode?: number;
  latencyMs?: number;
  /** Short error code, for example `TIMEOUT`. Never an error message. */
  errorType?: string;
  /** ISO 8601. The time of receipt is used when it is left out. */
  timestamp?: string;
  traceId?: string;
  /** Version of the SDK that sent the event. */
  sdkVersion?: string;
  /** Version of the third-party API that was called, for example `2024-06-20`. */
  apiVersion?: string;
  /** Used to notice when a successful response changes shape. */
  responseShape?: ResponseShape;
}

/**
 * An event after Integris has checked and normalized it. Every field is present, and the
 * tenant, provider and error category are filled in by the server, never taken from the sender.
 */
export interface CanonicalEvent {
  schemaVersion: EventSchemaVersion;
  eventId: string;
  tenantId: string;
  integrationId: string;
  provider: string;
  environment: EventEnvironment;
  operation: string;
  method: string | null;
  endpoint: string | null;
  statusCode: number | null;
  latencyMs: number | null;
  errorType: string | null;
  /** How Integris classified the failure, or null when the call did not fail. */
  errorCategory: string | null;
  timestamp: string;
  traceId: string | null;
  sdkVersion: string | null;
  apiVersion: string | null;
}
