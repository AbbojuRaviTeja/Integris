import http from "node:http";
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from "prom-client";

/**
 * The numbers Prometheus collects. Labels are kept few and fixed (routes, not URLs; no ids,
 * no emails), because every new label value creates a new series that costs memory forever.
 */
export const registry = new Registry();
collectDefaultMetrics({ register: registry, prefix: "integris_node_" });

export const httpRequests = new Counter({
  name: "integris_http_requests_total",
  help: "HTTP requests handled by the API.",
  labelNames: ["method", "route", "status"],
  registers: [registry],
});

export const httpDuration = new Histogram({
  name: "integris_http_request_duration_seconds",
  help: "Time to answer an HTTP request.",
  labelNames: ["method", "route"],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry],
});

export const batchesProcessed = new Counter({
  name: "integris_event_batches_processed_total",
  help: "Batches of events the worker finished or gave up on.",
  labelNames: ["result"],
  registers: [registry],
});

export const processingDelay = new Histogram({
  name: "integris_event_processing_delay_seconds",
  help: "Time from a batch being accepted to its events being stored and checked for incidents.",
  buckets: [0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20, 30, 60, 120, 300],
  registers: [registry],
});

export const notificationsSent = new Counter({
  name: "integris_notifications_total",
  help: "Notification attempts by result.",
  labelNames: ["type", "result"],
  registers: [registry],
});

export const queueJobs = new Gauge({
  name: "integris_queue_jobs",
  help: "Jobs in the event queue by state.",
  labelNames: ["state"],
  registers: [registry],
});

export const dependencyUp = new Gauge({
  name: "integris_dependency_up",
  help: "1 when a dependency answered the last readiness check, 0 when not.",
  labelNames: ["dependency"],
  registers: [registry],
});

/**
 * Serves /metrics on its own port, apart from the public API, so the numbers are never reachable
 * through the load balancer. Defaults to this machine only; in a container set METRICS_HOST to
 * 0.0.0.0 and allow the port only from the monitoring system's security group.
 */
export function startMetricsServer(port: number, host = "127.0.0.1"): http.Server {
  const server = http.createServer((request, response) => {
    if (request.method !== "GET" || request.url?.split("?")[0] !== "/metrics") {
      response.writeHead(404).end();
      return;
    }
    registry.metrics().then(
      (body) => {
        response.writeHead(200, { "content-type": registry.contentType }).end(body);
      },
      () => response.writeHead(500).end(),
    );
  });
  server.listen(port, host);
  return server;
}
