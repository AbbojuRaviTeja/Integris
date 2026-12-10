// Shared helpers for the end-to-end tests, which call a running API and worker.
const path = require("node:path");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");
const { Queue } = require("bullmq");
const { Redis } = require("ioredis");

require("dotenv").config({ path: path.resolve(__dirname, "../../../.env"), quiet: true });

const baseUrl = process.env.API_URL ?? `http://localhost:${process.env.API_PORT ?? 3001}/v1`;
const password = "correct-horse-battery-1";

async function call(method, route, { body, token, headers } = {}) {
  const response = await fetch(baseUrl + route, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/** Registers a throwaway workspace with one integration and an ingestion key. */
async function createWorkspace() {
  const email = `e2e-${randomUUID()}@example.com`;
  const account = await call("POST", "/auth/register", {
    body: { name: "E2E Test", email, password },
  });
  assert.equal(account.status, 201, JSON.stringify(account.body));
  const token = account.body.accessToken;

  const providers = await call("GET", "/integrations/providers", { token });
  const provider = providers.body[0].name ?? providers.body[0];
  const integration = await call("POST", "/integrations", {
    token,
    body: { name: "E2E integration", provider, environment: "PRODUCTION" },
  });
  assert.equal(integration.status, 201, JSON.stringify(integration.body));

  const apiKey = await call("POST", "/api-keys", {
    token,
    body: { name: "E2E key", scopes: ["events:write"] },
  });
  assert.equal(apiKey.status, 201, JSON.stringify(apiKey.body));

  return { email, password, token, integrationId: integration.body.id, apiKey: apiKey.body.key };
}

const usingKafka = process.env.EVENT_PIPELINE === "kafka";

/** Resolves once the Kafka consumers have finished every message sent so far. */
async function drainKafka() {
  const deadline = Date.now() + 40_000;
  while (Date.now() < deadline) {
    const { body } = await call("GET", "/health/pipeline");
    if (body.consumers > 0 && body.lag === 0) return;
    await sleep(200);
  }
  throw new Error("The consumers did not process the queued events. Is the worker running?");
}

function openQueue() {
  const connection = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
    maxRetriesPerRequest: null,
  });
  const queue = new Queue("integris-events", { connection });
  return {
    /** Resolves once the worker has no events left to process. */
    async drain() {
      if (usingKafka) await drainKafka();
      const deadline = Date.now() + 20_000;
      while (Date.now() < deadline) {
        const counts = await queue.getJobCounts("waiting", "active", "prioritized");
        if (Object.values(counts).every((count) => count === 0)) return;
        await sleep(100);
      }
      throw new Error("The worker did not process the queued events. Is it running?");
    },
    async close() {
      await queue.close();
      connection.disconnect();
    },
  };
}

module.exports = { call, createWorkspace, openQueue, password, usingKafka };
