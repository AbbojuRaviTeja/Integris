// Times the dashboard (PostgreSQL) and analytics (ClickHouse) queries on generated rows.
//
//   node load-tests/queries.mjs [rows]
//
// Needs: PostgreSQL, Redis and ClickHouse running, the backend built and port 3001 free.
// The rows are made up for this measurement, go into a temporary workspace, and are
// deleted at the end.
import { spawn, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const backend = join(dirname(fileURLToPath(import.meta.url)), "..", "backend");
const api = "http://localhost:3001/v1";
const rows = Number(process.argv[2] ?? 100_000);
if (!Number.isInteger(rows) || rows < 1) {
  console.error("Usage: node load-tests/queries.mjs [rows]");
  process.exit(1);
}
const clickhouseUrl =
  process.env.CLICKHOUSE_URL ?? "http://integris:integris-local@127.0.0.1:8123/integris";
const runs = 20;

const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const postgres = (query) =>
  docker(
    "exec",
    "integris-postgres-1",
    "psql",
    "-U",
    "integris_migrator",
    "-d",
    "integris",
    "-tAc",
    query,
  );
const clickhouse = (query) =>
  docker(
    "exec",
    "integris-clickhouse-1",
    "clickhouse-client",
    "--user",
    "integris",
    "--password",
    "integris-local",
    "--database",
    "integris",
    "--query",
    query,
  );

let server;
async function startApi(cacheSeconds) {
  server?.kill("SIGKILL");
  await sleep(1000);
  server = spawn("node", ["dist/main.js"], {
    cwd: backend,
    env: {
      ...process.env,
      CLICKHOUSE_URL: clickhouseUrl,
      DASHBOARD_CACHE_SECONDS: String(cacheSeconds),
    },
    stdio: "ignore",
  });
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (
      await fetch(`${api}/health/ready`).then(
        (r) => r.ok,
        () => false,
      )
    )
      return;
    await sleep(500);
  }
  throw new Error("The API did not start.");
}

async function call(method, route, { body, token } = {}) {
  const request = () =>
    fetch(api + route, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  // Inserting the rows takes long enough for the API to close the idle connection.
  const response = await request().catch(() => (method === "GET" ? request() : Promise.reject()));
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/** Asks for one page several times and returns the middle and slowest times. */
async function time(route, token) {
  const times = [];
  for (let run = 0; run < runs; run += 1) {
    const startedAt = performance.now();
    const { status } = await call("GET", route, { token });
    if (status !== 200) return { failedWithStatus: status };
    times.push(performance.now() - startedAt);
  }
  times.sort((a, b) => a - b);
  return { medianMs: Math.round(times[runs / 2]), slowestMs: Math.round(times[runs - 1]) };
}

let token;
let integrationId;
let organizationId;
try {
  await startApi(0);
  token = (
    await call("POST", "/auth/register", {
      body: {
        name: "Query test",
        email: `query-${randomUUID()}@example.com`,
        password: randomUUID(),
      },
    })
  ).body.accessToken;
  const providers = (await call("GET", "/integrations/providers", { token })).body;
  integrationId = (
    await call("POST", "/integrations", {
      token,
      body: {
        name: "Query test",
        provider: providers[0].name ?? providers[0],
        environment: "PRODUCTION",
      },
    })
  ).body.id;
  organizationId = postgres(
    `SELECT organization_id FROM integrations WHERE id = '${integrationId}'`,
  );

  // One call in twenty fails. All fall within the last 24 hours.
  postgres(`
    INSERT INTO api_events (id, organization_id, integration_id, event_id, provider, operation,
                            status_code, latency_ms, timestamp, environment)
    SELECT gen_random_uuid(), '${organizationId}', '${integrationId}', 'query-' || n, 'test',
           'operation-' || (n % 5), CASE WHEN n % 20 = 0 THEN 500 ELSE 200 END, 50 + n % 400,
           now() - (n % 86000) * interval '1 second', 'PRODUCTION'
    FROM generate_series(1, ${rows}) AS n`);
  postgres("ANALYZE api_events");
  clickhouse(`
    INSERT INTO events (organization_id, integration_id, event_id, environment, provider,
                        operation, endpoint, method, status_code, error_type, failed,
                        succeeded, latency_ms, timestamp)
    SELECT toUUID('${organizationId}'), toUUID('${integrationId}'), concat('query-', toString(number)),
           'PRODUCTION', 'test', concat('operation-', toString(number % 5)), '', '',
           if(number % 20 = 0, 500, 200), '', number % 20 = 0, number % 20 != 0,
           50 + number % 400, now64(3) - toIntervalSecond(number % 86000)
    FROM numbers(${rows})`);

  const report = { rows, runsPerQuery: runs };
  report.dashboardWithoutCache = await time("/dashboard/summary", token);
  report.analyticsOverview = await time("/analytics/overview?range=24h", token);
  report.analyticsRequestVolume = await time("/analytics/request-volume?range=24h", token);
  report.analyticsEndpoints = await time("/analytics/endpoints?range=24h", token);
  await startApi(15);
  await call("GET", "/dashboard/summary", { token });
  report.dashboardFromCache = await time("/dashboard/summary", token);
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (organizationId) {
    for (const table of ["events", "events_per_minute"]) {
      clickhouse(`ALTER TABLE ${table} DELETE WHERE organization_id = toUUID('${organizationId}')`);
    }
  }
  if (integrationId) {
    // Deletes its rows in PostgreSQL too. Directly, as it can take longer than a request may.
    postgres(`DELETE FROM integrations WHERE id = '${integrationId}'`);
  }
  server?.kill("SIGKILL");
}
