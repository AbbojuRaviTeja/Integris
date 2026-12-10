// k6 script: many applications sending events at once. Run it through run.mjs.
import http from "k6/http";
import { check, sleep } from "k6";
import { Counter } from "k6/metrics";

const batchSize = 10;
const failurePercent = Number(__ENV.FAILURE_PERCENT || 0);
const accepted = new Counter("events_accepted");
// Failed requests, counted by what went wrong. 0 means no response arrived at all.
const failureStatuses = [0, 429, 500, 503];
const failedWith = Object.fromEntries(
  [...failureStatuses, "other"].map((status) => [status, new Counter(`failed_${status}`)]),
);

const profiles = {
  // One sender: how fast is a request when nothing competes with it?
  baseline: { executor: "constant-vus", vus: 1, duration: "30s" },
  // The traffic we expect on a busy day.
  load: { executor: "constant-vus", vus: 20, duration: "60s" },
  // More and more senders, to find where it stops keeping up.
  stress: {
    executor: "ramping-vus",
    startVUs: 0,
    stages: [
      { duration: "20s", target: 50 },
      { duration: "20s", target: 100 },
      { duration: "20s", target: 200 },
      { duration: "20s", target: 200 },
    ],
  },
  // A sudden rush, then back to quiet.
  spike: {
    executor: "ramping-vus",
    startVUs: 5,
    stages: [
      { duration: "15s", target: 5 },
      { duration: "5s", target: 150 },
      { duration: "15s", target: 150 },
      { duration: "5s", target: 5 },
      { duration: "15s", target: 5 },
    ],
  },
  // Moderate traffic for longer, to catch slow leaks.
  soak: { executor: "constant-vus", vus: 5, duration: "5m" },
};

export const options = {
  scenarios: { [__ENV.PROFILE]: profiles[__ENV.PROFILE] },
  summaryTrendStats: ["avg", "p(50)", "p(95)", "p(99)", "max"],
};

function id() {
  return `load-${__VU}-${__ITER}-${Math.random().toString(36).slice(2)}`;
}

export default function () {
  const events = [];
  for (let index = 0; index < batchSize; index += 1) {
    const failed = Math.random() * 100 < failurePercent;
    events.push({
      eventId: `${id()}-${index}`,
      integrationId: __ENV.INTEGRATION_ID,
      environment: "PRODUCTION",
      operation: `operation-${index % 5}`,
      statusCode: failed ? 503 : 200,
      latencyMs: Math.round(50 + Math.random() * 400),
    });
  }
  const response = http.post(`${__ENV.BASE_URL}/events/ingest`, JSON.stringify({ events }), {
    headers: { "content-type": "application/json", authorization: `Bearer ${__ENV.API_KEY}` },
  });
  if (check(response, { accepted: (r) => r.status === 202 })) accepted.add(batchSize);
  else failedWith[failureStatuses.includes(response.status) ? response.status : "other"].add(1);
  sleep(0.1);
}

export function handleSummary(data) {
  const value = (metric, field) => data.metrics[metric]?.values[field] ?? 0;
  return {
    stdout: JSON.stringify({
      requests: value("http_reqs", "count"),
      requestsPerSecond: value("http_reqs", "rate"),
      p50: value("http_req_duration", "p(50)"),
      p95: value("http_req_duration", "p(95)"),
      p99: value("http_req_duration", "p(99)"),
      errorPercent: value("http_req_failed", "rate") * 100,
      eventsAccepted: value("events_accepted", "count"),
      failuresByStatus: Object.fromEntries(
        [...failureStatuses, "other"]
          .map((status) => [status, value(`failed_${status}`, "count")])
          .filter(([, count]) => count > 0),
      ),
    }),
  };
}
