// Stops PostgreSQL and Redis for a moment and checks that the API says so plainly, stays up, and
// recovers by itself. Run with: pnpm test:failure   (needs Docker and a running API and worker).
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const { setTimeout: sleep } = require("node:timers/promises");
const { describe, it } = require("node:test");
const { call, createWorkspace } = require("../e2e/helpers");

const root = path.resolve(__dirname, "../../..");
const compose = (...args) => execFileSync("docker", ["compose", ...args], { cwd: root, stdio: "pipe" });
const base = process.env.API_URL ?? `http://localhost:${process.env.API_PORT ?? 3001}/v1`;

async function ready() {
  const response = await fetch(`${base}/health/ready`);
  return { status: response.status, body: await response.json() };
}

async function until(check, what, seconds = 60) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await sleep(500);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

for (const [service, field] of [["redis", "redis"], ["postgres", "database"]]) {
  describe(`${service} outage`, () => {
    it("is reported as not ready, the API stays alive, and it recovers", async (t) => {
      const workspace = await createWorkspace();
      assert.equal((await ready()).status, 200);

      compose("stop", service);
      t.after(() => compose("start", service));

      await until(async () => (await ready()).status === 503, "readiness to report the outage");
      const down = await ready();
      assert.equal(down.body[field], "unavailable");
      // The process itself is fine, so the platform must not restart it.
      assert.equal((await fetch(`${base}/health`)).status, 200);

      // Requests fail quickly and politely instead of hanging or crashing the process.
      const started = Date.now();
      const ingest = await call("POST", "/events/ingest", {
        token: workspace.apiKey,
        body: { events: [{ eventId: randomUUID(), integrationId: workspace.integrationId, operation: "x", environment: "PRODUCTION" }] },
      });
      assert.ok(ingest.status >= 500 && ingest.status < 600, `ingest answered ${ingest.status}`);
      assert.ok(Date.now() - started < 15_000, "ingestion must not hang");

      compose("start", service);
      await until(async () => (await ready()).status === 200, "readiness to recover", 90);

      // Nothing was lost: the same request is accepted now.
      const retry = await call("POST", "/events/ingest", {
        token: workspace.apiKey,
        body: { events: [{ eventId: randomUUID(), integrationId: workspace.integrationId, operation: "x", environment: "PRODUCTION" }] },
      });
      assert.equal(retry.status, 202, JSON.stringify(retry.body));
      await call("DELETE", `/integrations/${workspace.integrationId}`, { token: workspace.token });
    });
  });
}
