// Runs one load test against a freshly started API and workers and prints what happened.
//
//   node load-tests/run.mjs <baseline|load|stress|spike|soak> [--kafka] [--failures=50] [--workers=3]
//
// Needs: PostgreSQL and Redis running (and Redpanda for --kafka), the backend built, and
// no other API on port 3001.
import { spawn, execFileSync } from "node:child_process";
import { openSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { cpus, totalmem, platform } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const backend = join(here, "..", "backend");
const api = "http://localhost:3001/v1";
const [profile, ...flags] = process.argv.slice(2);
const kafka = flags.includes("--kafka");
const option = (name, otherwise) =>
  Number(flags.find((flag) => flag.startsWith(`--${name}=`))?.split("=")[1] ?? otherwise);
const failures = option("failures", 0);
const workers = option("workers", 1);
if (!["baseline", "load", "stress", "spike", "soak"].includes(profile)) {
  console.error("Usage: node load-tests/run.mjs <baseline|load|stress|spike|soak> [--kafka]");
  process.exit(1);
}

const env = {
  ...process.env,
  EVENT_PIPELINE: kafka ? "kafka" : "redis",
  // The point is to find the system's limit, not the per-key limit.
  INGEST_RATE_LIMIT_PER_MINUTE: "100000000",
};
// Set LOAD_LOG_DIR to keep what the API and worker printed.
const start = (entry) => {
  const directory = process.env.LOAD_LOG_DIR;
  const log = directory ? openSync(join(directory, `${entry}.log`), "w") : "ignore";
  return spawn("node", [`dist/${entry}.js`], { cwd: backend, env, stdio: ["ignore", log, log] });
};

async function call(method, route, { body, token } = {}) {
  const response = await fetch(api + route, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const sql = (query) =>
  Number(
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
    ),
  );
const redisCount = (command, key) =>
  Number(docker("exec", "integris-redis-1", "redis-cli", command, key));

/** Batches waiting to be processed. */
async function backlog() {
  if (kafka) {
    // The first try can hit a connection the API closed while this script was busy.
    const health = await call("GET", "/health/pipeline").catch(() =>
      call("GET", "/health/pipeline"),
    );
    return health.lag ?? 0;
  }
  const queue = "bull:integris-events:";
  return redisCount("llen", `${queue}wait`) + redisCount("llen", `${queue}active`);
}

/** Total CPU seconds used and memory held by each process. */
function usage(pids) {
  if (platform() === "win32") {
    const out = execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        `Get-Process -Id ${pids.join(",")} | ForEach-Object { "$($_.Id) $($_.CPU) $($_.WorkingSet64)" }`,
      ],
      { encoding: "utf8" },
    );
    const rows = new Map(
      out
        .trim()
        .split(/\r?\n/)
        .map((line) => {
          const [pid, cpu, memory] = line.split(" ").map(Number);
          return [pid, { cpuSeconds: cpu, memoryMb: memory / 1024 / 1024 }];
        }),
    );
    return pids.map((pid) => rows.get(pid));
  }
  return pids.map((pid) => {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
    const pages = Number(readFileSync(`/proc/${pid}/statm`, "utf8").split(" ")[1]);
    return {
      cpuSeconds: (Number(stat[11]) + Number(stat[12])) / 100,
      memoryMb: (pages * 4) / 1024,
    };
  });
}

// The API first, then the workers.
const processes = [start("main"), ...Array.from({ length: workers }, () => start("worker"))];
const pids = processes.map((child) => child.pid);
try {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const health = await call("GET", "/health/pipeline");
      if (!kafka || health.consumers > 0) break;
    } catch {
      // Not listening yet.
    }
    if (attempt > 120) throw new Error("The API or worker did not start.");
    await sleep(500);
  }
  // Work left over from earlier, such as scheduled incident checks, would skew the numbers.
  for (let attempt = 0; (await backlog()) > 0; attempt += 1) {
    if (attempt > 120) throw new Error("Events are already waiting; let them finish first.");
    await sleep(1000);
  }

  const account = await call("POST", "/auth/register", {
    body: { name: "Load test", email: `load-${randomUUID()}@example.com`, password: randomUUID() },
  });
  const token = account.accessToken;
  const providers = await call("GET", "/integrations/providers", { token });
  const integration = await call("POST", "/integrations", {
    token,
    body: {
      name: "Load test",
      provider: providers[0].name ?? providers[0],
      environment: "PRODUCTION",
    },
  });
  const key = await call("POST", "/api-keys", {
    token,
    body: { name: "load", scopes: ["events:write"] },
  });
  const stored = () =>
    sql(`SELECT count(*) FROM api_events WHERE integration_id = '${integration.id}'`);

  const before = usage(pids);
  const peak = { backlog: 0, connections: 0, apiMemoryMb: 0, workerMemoryMb: 0 };
  let sampling = true;
  const sampler = (async () => {
    while (sampling) {
      const [apiUse, ...workerUse] = usage(pids);
      peak.apiMemoryMb = Math.max(peak.apiMemoryMb, apiUse.memoryMb);
      peak.workerMemoryMb = Math.max(
        peak.workerMemoryMb,
        workerUse.reduce((total, use) => total + use.memoryMb, 0),
      );
      // A missed sample is not worth ending the run for.
      peak.backlog = Math.max(peak.backlog, await backlog().catch(() => 0));
      peak.connections = Math.max(
        peak.connections,
        sql("SELECT count(*) FROM pg_stat_activity WHERE usename = 'integris_app'"),
      );
      await sleep(2000);
    }
  })();

  const startedAt = Date.now();
  const k6 = spawn(
    "docker",
    [
      "run",
      "--rm",
      "-i",
      "--add-host=host.docker.internal:host-gateway",
      "-e",
      `PROFILE=${profile}`,
      "-e",
      `FAILURE_PERCENT=${failures}`,
      "-e",
      "BASE_URL=http://host.docker.internal:3001/v1",
      "-e",
      `API_KEY=${key.key}`,
      "-e",
      `INTEGRATION_ID=${integration.id}`,
      "grafana/k6:2.3.0",
      "run",
      "--quiet",
      "-",
    ],
    { stdio: ["pipe", "pipe", "ignore"] },
  );
  let output = "";
  k6.stdout.on("data", (chunk) => (output += chunk));
  k6.stdin.end(readFileSync(join(here, "ingest.js")));
  const code = await new Promise((resolve) => k6.on("close", resolve));
  if (code !== 0) throw new Error(`k6 failed with code ${code}: ${output}`);
  const sendingSeconds = (Date.now() - startedAt) / 1000;
  const result = JSON.parse(output.slice(output.indexOf("{")));
  const storedWhenSendingEnded = stored();

  // Wait for the worker to finish what is waiting.
  let count = storedWhenSendingEnded;
  let lastChange = Date.now();
  while (count < result.eventsAccepted && Date.now() - lastChange < 60_000) {
    await sleep(2000);
    const now = stored();
    if (now !== count) lastChange = Date.now();
    count = now;
  }
  const totalSeconds = (Date.now() - startedAt) / 1000;
  sampling = false;
  await sampler;
  const after = usage(pids);
  const cores = (index) => (after[index].cpuSeconds - before[index].cpuSeconds) / totalSeconds;

  const round = (value, digits = 0) => Number(value.toFixed(digits));
  console.log(
    JSON.stringify(
      {
        profile,
        pipeline: kafka ? "kafka" : "redis",
        failurePercent: failures,
        workers,
        machine: `${cpus()[0].model.trim()}, ${cpus().length} threads, ${round(totalmem() / 2 ** 30)} GB`,
        sendingSeconds: round(sendingSeconds),
        requests: result.requests,
        requestsPerSecond: round(result.requestsPerSecond, 1),
        errorPercent: round(result.errorPercent, 2),
        failuresByStatus: result.failuresByStatus,
        latencyMs: { p50: round(result.p50), p95: round(result.p95), p99: round(result.p99) },
        eventsAccepted: result.eventsAccepted,
        eventsAcceptedPerSecond: round(result.eventsAccepted / sendingSeconds),
        eventsStored: count,
        secondsToCatchUpAfterSending: round(totalSeconds - sendingSeconds),
        workerEventsPerSecond: round(count / totalSeconds),
        peakBacklogBatches: peak.backlog,
        peakDatabaseConnections: peak.connections,
        apiCpuCores: round(cores(0), 2),
        // All workers together.
        workerCpuCores: round(
          pids.slice(1).reduce((total, _, index) => total + cores(index + 1), 0),
          2,
        ),
        apiPeakMemoryMb: round(peak.apiMemoryMb),
        workerPeakMemoryMb: round(peak.workerMemoryMb),
      },
      null,
      2,
    ),
  );
  // Removes the test events too.
  await call("DELETE", `/integrations/${integration.id}`, { token });
} finally {
  for (const child of processes) child.kill("SIGKILL");
}
