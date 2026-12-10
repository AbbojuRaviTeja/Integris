/**
 * Starts OpenTelemetry when OTEL_EXPORTER_OTLP_ENDPOINT is set. This file must be
 * imported before anything else: it can only watch libraries that load after it.
 */
import { config } from "dotenv";
import { basename } from "node:path";

config({ path: ["../.env", ".env"], quiet: true });

if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  // Loaded only when wanted, so tracing costs nothing when it is off.
  const { NodeSDK } = require("@opentelemetry/sdk-node");
  const { OTLPTraceExporter } = require("@opentelemetry/exporter-trace-otlp-http");
  const { HttpInstrumentation } = require("@opentelemetry/instrumentation-http");
  const { ExpressInstrumentation } = require("@opentelemetry/instrumentation-express");
  const { PgInstrumentation } = require("@opentelemetry/instrumentation-pg");
  const { IORedisInstrumentation } = require("@opentelemetry/instrumentation-ioredis");

  // Only traces are collected.
  process.env.OTEL_METRICS_EXPORTER ??= "none";
  process.env.OTEL_LOGS_EXPORTER ??= "none";
  const entry = basename(process.argv[1] ?? "", ".js");
  const sdk = new NodeSDK({
    serviceName: entry === "worker" ? "integris-worker" : "integris-api",
    traceExporter: new OTLPTraceExporter(),
    instrumentations: [
      new HttpInstrumentation({
        // Health checks would drown everything else.
        ignoreIncomingRequestHook: (request: { url?: string }) =>
          request.url?.startsWith("/v1/health") ?? false,
      }),
      new ExpressInstrumentation(),
      // Only as part of a request or batch: the queue asks Redis for work all the time.
      new PgInstrumentation({ requireParentSpan: true }),
      new IORedisInstrumentation({ requireParentSpan: true }),
    ],
  });
  sdk.start();
  process.once("SIGTERM", () => void sdk.shutdown().catch(() => undefined));
}
