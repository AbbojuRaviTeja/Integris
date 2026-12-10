// Batches the worker cannot process must be kept, visible only to their owner, and replayable.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, describe, it } = require("node:test");
const { setTimeout: sleep } = require("node:timers/promises");
const { Queue } = require("bullmq");
const { Redis } = require("ioredis");
const { call, createWorkspace } = require("./helpers");

describe("failed events", () => {
  let workspace;
  let other;
  let organizationId;
  let connection;
  let queue;

  before(async () => {
    workspace = await createWorkspace();
    other = await createWorkspace();
    const organization = await call("GET", "/organization", { token: workspace.token });
    organizationId = organization.body.id;
    connection = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
      maxRetriesPerRequest: null,
    });
    queue = new Queue("integris-events", { connection });
  });

  after(async () => {
    for (const item of [workspace, other]) {
      if (item) {
        await call("DELETE", `/integrations/${item.integrationId}`, { token: item.token });
      }
    }
    await queue?.close();
    connection?.disconnect();
  });

  /** Puts a batch straight on the queue, past the checks the API would make. */
  async function queueBatch(event) {
    const batchId = randomUUID();
    await queue.add(
      "ingest",
      {
        batchId,
        apiKey: { id: "e2e", organizationId, integrationId: null, scopes: ["events:write"] },
        events: [
          {
            eventId: randomUUID(),
            integrationId: workspace.integrationId,
            operation: "replayed-call",
            environment: "PRODUCTION",
            ...event,
          },
        ],
      },
      { attempts: 1, removeOnComplete: true },
    );
    return batchId;
  }

  async function waitFor(batchId, status) {
    const deadline = Date.now() + 20_000;
    let found;
    while (Date.now() < deadline) {
      const list = await call("GET", "/failed-events", { token: workspace.token });
      assert.equal(list.status, 200, JSON.stringify(list.body));
      found = list.body.find((batch) => batch.id === batchId);
      if (found?.status === status) return found;
      await sleep(200);
    }
    throw new Error(`Batch never became ${status}: ${JSON.stringify(found)}`);
  }

  const replay = (batchId, token = workspace.token) =>
    call("POST", `/failed-events/${batchId}/replay`, { token });

  it("keeps a batch that cannot be processed, with the reason", async () => {
    const batchId = await queueBatch({ integrationId: randomUUID() });
    const batch = await waitFor(batchId, "FAILED");
    assert.match(batch.reason, /not in this workspace/);
    assert.equal(batch.eventCount, 1);

    const detail = await call("GET", `/failed-events/${batchId}`, { token: workspace.token });
    assert.equal(detail.body.events[0].operation, "replayed-call");
  });

  it("returns a batch to the list when the replay fails too", async () => {
    const batchId = await queueBatch({ integrationId: randomUUID() });
    await waitFor(batchId, "FAILED");
    assert.equal((await replay(batchId)).status, 202);
    const deadline = Date.now() + 20_000;
    let batch;
    do {
      await sleep(200);
      batch = await waitFor(batchId, "FAILED");
    } while (batch.replayCount !== 1 && Date.now() < deadline);
    assert.equal(batch.replayCount, 1);
  });

  it("processes a replayed batch once the cause is gone", async () => {
    // Slightly too far in the future now, acceptable a few seconds later.
    const timestamp = new Date(Date.now() + 5 * 60_000 + 3000).toISOString();
    const batchId = await queueBatch({ timestamp });
    await waitFor(batchId, "FAILED");
    await sleep(3500);

    assert.equal((await replay(batchId)).status, 202);
    await waitFor(batchId, "REPLAYED");
    assert.equal((await replay(batchId)).status, 409);
  });

  it("hides failed batches from other workspaces", async () => {
    const batchId = await queueBatch({ integrationId: randomUUID() });
    await waitFor(batchId, "FAILED");

    const list = await call("GET", "/failed-events", { token: other.token });
    assert.deepEqual(list.body, []);
    const detail = await call("GET", `/failed-events/${batchId}`, { token: other.token });
    assert.equal(detail.status, 404);
    assert.equal((await replay(batchId, other.token)).status, 404);
  });
});
