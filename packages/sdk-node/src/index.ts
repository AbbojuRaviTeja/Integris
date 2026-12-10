import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { EventSchemaVersion, IncomingEvent } from "@integris/event-contracts";
import { classifyError, sanitizeEndpoint } from "./sanitize";
import { shapeOf } from "./shape";

export { classifyError, sanitizeEndpoint, shapeOf };

// Written out so the published types do not depend on the contracts package; the compiler
// still checks it against the contract where events are built.
export type Environment = "DEVELOPMENT" | "STAGING" | "PRODUCTION";

/** Sent with every event. Keep in step with `version` in package.json. */
const sdkVersion = "0.3.0";
const schemaVersion: EventSchemaVersion = 1;
/** Responses larger than this are not read to find their shape. */
const maxInspectedBytes = 1_000_000;

export interface IntegrisOptions {
  /** API key with the `events:write` scope. */
  apiKey: string;
  /** Base URL of the Integris API, for example `http://localhost:3001`. */
  baseUrl: string;
  integrationId: string;
  environment: Environment;
  /** Events per request, 1–100. Default 50. */
  batchSize?: number;
  /** How often buffered events are sent. Default 5000 ms. */
  flushIntervalMs?: number;
  /** Events kept in memory while the API is unreachable; the oldest are dropped. Default 1000. */
  maxQueueSize?: number;
  /** Retries for each batch after the first attempt. Default 3. */
  maxRetries?: number;
  /** First retry delay; doubles on each retry. Default 500 ms. */
  retryDelayMs?: number;
  /** Time limit for each request to Integris. Default 5000 ms. */
  timeoutMs?: number;
  /**
   * Report the field names and types of successful JSON responses, so Integris can warn you
   * when they change. Values are never sent. Off by default.
   */
  captureResponseShape?: boolean;
  /** Called when delivery fails. `dropped` is the number of events permanently lost. */
  onError?: (error: Error, dropped: number) => void;
  fetch?: typeof fetch;
}

export interface CallDetails {
  /** Short name for the call, for example `create-charge`. */
  operation: string;
  method?: string;
  /** URL or path. It is sanitized before being sent. */
  endpoint?: string;
  traceId?: string;
  /** Version of the third-party API being called, for example `2024-06-20`. */
  apiVersion?: string;
}

export interface CaptureInput extends CallDetails {
  statusCode?: number;
  latencyMs?: number;
  errorType?: string;
  timestamp?: Date;
  /**
   * The parsed body of a successful response. Only its field names and types are sent, and
   * only when `captureResponseShape` is on.
   */
  responseBody?: unknown;
}

type SendResult = { delivered: true } | { delivered: false; retryable: boolean; error: Error };

function statusOf(value: unknown): number | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { status, statusCode } = value as { status?: unknown; statusCode?: unknown };
  const found = typeof status === "number" ? status : statusCode;
  return typeof found === "number" ? found : undefined;
}

/** A copy of a successful JSON `fetch` response, so reading it leaves the original intact. */
function readableCopy(result: unknown): Response | undefined {
  if (!(result instanceof Response) || !result.ok || result.bodyUsed) return undefined;
  if (!result.headers.get("content-type")?.includes("json")) return undefined;
  if (Number(result.headers.get("content-length") ?? 0) > maxInspectedBytes) return undefined;
  return result.clone();
}

export class IntegrisClient {
  private readonly options: IntegrisOptions;
  private readonly url: string;
  private readonly batchSize: number;
  private readonly maxQueueSize: number;
  private readonly timer: NodeJS.Timeout;
  private queue: IncomingEvent[] = [];
  private flushing: Promise<void> = Promise.resolve();
  /** Responses still being read for their shape. */
  private readonly reading = new Set<Promise<void>>();
  private unreachable = false;
  private closed = false;

  constructor(options: IntegrisOptions) {
    if (!options.apiKey || !options.baseUrl || !options.integrationId) {
      throw new Error("apiKey, baseUrl and integrationId are required.");
    }
    this.options = options;
    this.url = `${options.baseUrl.replace(/\/+$/, "")}/v1/events/ingest`;
    this.batchSize = Math.min(100, Math.max(1, options.batchSize ?? 50));
    this.maxQueueSize = Math.max(1, options.maxQueueSize ?? 1000);
    this.timer = setInterval(() => void this.flush(), options.flushIntervalMs ?? 5000);
    // Never keep the host process alive just to send telemetry.
    this.timer.unref();
  }

  /** Number of events waiting to be sent. */
  get pending(): number {
    return this.queue.length;
  }

  /** Buffers one event. Never throws and never blocks the caller. */
  capture(input: CaptureInput): void {
    if (this.closed) return;
    const { statusCode, latencyMs } = input;
    const event: IncomingEvent = {
      schemaVersion,
      sdkVersion,
      eventId: randomUUID(),
      integrationId: this.options.integrationId,
      environment: this.options.environment,
      operation: (input.operation.split(/[?#]/, 1)[0] ?? "").trim().slice(0, 128) || "unknown",
      timestamp: (input.timestamp ?? new Date()).toISOString(),
    };
    if (input.method) event.method = input.method.toUpperCase().slice(0, 12);
    if (input.endpoint) event.endpoint = sanitizeEndpoint(input.endpoint);
    if (statusCode !== undefined && Number.isInteger(statusCode)) {
      if (statusCode >= 100 && statusCode <= 599) event.statusCode = statusCode;
    }
    if (latencyMs !== undefined && Number.isFinite(latencyMs)) {
      event.latencyMs = Math.min(600_000, Math.max(0, Math.round(latencyMs)));
    }
    if (input.errorType) {
      event.errorType = input.errorType
        .toUpperCase()
        .replace(/[^A-Z0-9_]/g, "_")
        .slice(0, 80);
    }
    if (input.traceId) event.traceId = input.traceId.slice(0, 128);
    if (input.apiVersion) event.apiVersion = input.apiVersion.slice(0, 32);
    if (this.options.captureResponseShape && input.responseBody !== undefined) {
      const shape = shapeOf(input.responseBody);
      if (shape) event.responseShape = shape;
    }

    this.queue.push(event);
    this.trimQueue();
    if (!this.unreachable && this.queue.length >= this.batchSize) void this.flush();
  }

  /**
   * Runs an API call and records its status, latency and failure type. The result or error of
   * the call is passed through unchanged.
   */
  async monitor<T>(details: CallDetails, call: () => Promise<T>): Promise<T> {
    const startedAt = performance.now();
    const measure = (outcome: {
      statusCode: number | undefined;
      errorType?: string;
    }): CaptureInput => {
      const { statusCode, errorType } = outcome;
      return {
        ...details,
        latencyMs: performance.now() - startedAt,
        timestamp: new Date(),
        ...(statusCode === undefined ? {} : { statusCode }),
        ...(errorType === undefined ? {} : { errorType }),
      };
    };
    const record = (outcome: { statusCode: number | undefined; errorType?: string }) =>
      this.capture(measure(outcome));
    try {
      const result = await call();
      const body = this.options.captureResponseShape ? readableCopy(result) : undefined;
      if (body) this.captureWithBody(measure({ statusCode: statusOf(result) }), body);
      else record({ statusCode: statusOf(result) });
      return result;
    } catch (error) {
      const statusCode = statusOf(error);
      record(
        statusCode === undefined ? { statusCode, errorType: classifyError(error) } : { statusCode },
      );
      throw error;
    }
  }

  /** Sends buffered events. Safe to call at any time; concurrent calls run one after another. */
  flush(): Promise<void> {
    this.flushing = this.flushing.then(async () => {
      await Promise.all(this.reading);
      await this.drain();
    });
    return this.flushing;
  }

  /** Stops the timer and makes a final attempt to send buffered events. */
  async shutdown(): Promise<void> {
    await Promise.all(this.reading);
    this.closed = true;
    clearInterval(this.timer);
    await this.flush();
  }

  /** Records the call once its response has been read, without making the caller wait. */
  private captureWithBody(input: CaptureInput, body: Response): void {
    // Gives up on a body that never ends. The timer does not keep the process alive.
    const tooSlow = sleep(this.options.timeoutMs ?? 5000, undefined, { ref: false });
    const task: Promise<void> = Promise.race([body.json().catch(() => undefined), tooSlow])
      .then((responseBody: unknown) => this.capture({ ...input, responseBody }))
      .finally(() => {
        this.reading.delete(task);
      });
    this.reading.add(task);
  }

  private async drain(): Promise<void> {
    while (this.queue.length > 0) {
      const batch = this.queue.splice(0, this.batchSize);
      const result = await this.sendWithRetries(batch);
      if (result.delivered) {
        this.unreachable = false;
        continue;
      }
      if (result.retryable) {
        // Keep the events for the next flush. Event IDs make resending safe.
        this.unreachable = true;
        this.queue = batch.concat(this.queue);
        this.report(result.error, this.trimQueue());
        return;
      }
      this.report(result.error, batch.length);
    }
  }

  private async sendWithRetries(batch: IncomingEvent[]): Promise<SendResult> {
    const maxRetries = this.options.maxRetries ?? 3;
    const baseDelay = this.options.retryDelayMs ?? 500;
    let result = await this.send(batch);
    for (let attempt = 0; attempt < maxRetries; attempt += 1) {
      if (result.delivered || !result.retryable) break;
      // Jitter: a random part of the wait, so many clients do not retry at the same moment.
      const delay = baseDelay * 2 ** attempt * (0.5 + Math.random() / 2);
      await new Promise((resolve) => setTimeout(resolve, delay));
      result = await this.send(batch);
    }
    return result;
  }

  private async send(batch: IncomingEvent[]): Promise<SendResult> {
    try {
      const response = await (this.options.fetch ?? fetch)(this.url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.options.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ events: batch }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 5000),
      });
      // Read the body so the connection can be reused.
      await response.text().catch(() => "");
      if (response.ok) return { delivered: true };
      const retryable =
        response.status === 408 || response.status === 429 || response.status >= 500;
      return {
        delivered: false,
        retryable,
        error: new Error(`Integris API responded with HTTP ${response.status}.`),
      };
    } catch (error) {
      return {
        delivered: false,
        retryable: true,
        error: error instanceof Error ? error : new Error(String(error)),
      };
    }
  }

  private trimQueue(): number {
    const excess = Math.max(0, this.queue.length - this.maxQueueSize);
    if (excess > 0) this.queue.splice(0, excess);
    return excess;
  }

  private report(error: Error, dropped: number): void {
    try {
      this.options.onError?.(error, dropped);
    } catch {
      // A failing error handler must not break delivery.
    }
  }
}
