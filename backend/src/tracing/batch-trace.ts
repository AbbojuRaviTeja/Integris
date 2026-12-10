import { context, propagation, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";

/**
 * A request is answered by the API but finished later by the worker, in another process.
 * These two functions carry the trace across the queue, so both show up as one story.
 * Without tracing switched on they do nothing.
 */
export function currentTrace(): Record<string, string> | undefined {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  return Object.keys(carrier).length ? carrier : undefined;
}

export function traced<T>(
  carrier: Record<string, string> | undefined,
  attributes: Record<string, string | number>,
  work: () => Promise<T>,
): Promise<T> {
  return trace
    .getTracer("integris")
    .startActiveSpan(
      "process batch",
      { kind: SpanKind.CONSUMER, attributes },
      propagation.extract(context.active(), carrier ?? {}),
      async (span) => {
        try {
          return await work();
        } catch (error) {
          span.setStatus({ code: SpanStatusCode.ERROR, message: String(error) });
          throw error;
        } finally {
          span.end();
        }
      },
    );
}
