// The Kafka pipeline. Runs only when the API and worker use it (EVENT_PIPELINE=kafka).
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, describe, it } = require("node:test");
const { setTimeout: sleep } = require("node:timers/promises");
const { call, createWorkspace, openQueue, usingKafka } = require("./helpers");

describe("kafka pipeline", { skip: !usingKafka && "EVENT_PIPELINE is not kafka" }, () => {
  let workspace;
  let organizationId;
  let queue;
  let kafka;
  let producer;
  let reader;
  const announcements = [];

  before(async () => {
    const { createKafka } = require("../../dist-test/kafka/client");
    workspace = await createWorkspace();
    organizationId = (await call("GET", "/organization", { token: workspace.token })).body.id;
    queue = openQueue();
    kafka = createKafka();
    producer = kafka.producer();
    await producer.connect();

    // Another application listening for incident changes, with its own consumer group.
    reader = kafka.consumer({
      kafkaJS: { groupId: `test-${randomUUID()}`, fromBeginning: false },
    });
    await reader.connect();
    await reader.subscribe({ topics: ["integration.incidents"] });
    await reader.run({
      eachMessage: async ({ message }) => {
        announcements.push({
          key: message.key?.toString(),
          messageId: message.headers?.messageId?.toString(),
          ...JSON.parse(message.value.toString()),
        });
      },
    });
    const deadline = Date.now() + 20_000;
    while (reader.assignment().length === 0 && Date.now() < deadline) await sleep(100);
  });

  after(async () => {
    await reader?.disconnect();
    await producer?.disconnect();
    await queue?.close();
    if (workspace) {
      await call("DELETE", `/integrations/${workspace.integrationId}`, {
        token: workspace.token,
      });
    }
  });

  const event = (fields) => ({
    eventId: randomUUID(),
    integrationId: workspace.integrationId,
    environment: "PRODUCTION",
    operation: "kafka.check",
    timestamp: new Date().toISOString(),
    ...fields,
  });

  /** Writes a batch straight to the topic, as a redelivery would. */
  const publish = (batch) =>
    producer.send({
      topic: "integration.events",
      messages: [
        {
          key: `${organizationId}:${workspace.integrationId}`,
          value: JSON.stringify(batch),
        },
      ],
    });

  const batchOf = (events) => ({
    batchId: randomUUID(),
    apiKey: { id: "e2e", organizationId, integrationId: null, scopes: ["events:write"] },
    events,
  });

  async function until(find, what) {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      const found = await find();
      if (found) return found;
      await sleep(200);
    }
    throw new Error(`Timed out waiting for ${what}.`);
  }

  const incidents = async () => (await call("GET", "/incidents", { token: workspace.token })).body;

  it("reports its consumers and how far behind they are", async () => {
    await queue.drain();
    const { body } = await call("GET", "/health/pipeline");
    assert.equal(body.pipeline, "kafka");
    assert.ok(body.consumers >= 1);
    assert.equal(body.lag, 0);
  });

  it("changes nothing when the same message is delivered again", async () => {
    const batch = batchOf([1, 2, 3].map(() => event({ errorType: "TIMEOUT" })));
    await publish(batch);
    await publish(batch);
    await publish(batch);
    await queue.drain();

    const found = await incidents();
    assert.equal(found.length, 1);
    const detail = await call("GET", `/incidents/${found[0].id}`, { token: workspace.token });
    assert.equal(detail.body._count.events, 3);
  });

  it("announces the incident through the outbox, once", async () => {
    const mine = () =>
      announcements.filter((item) => item.integrationId === workspace.integrationId);
    await until(() => mine().length > 0, "the incident announcement");
    await sleep(1500);
    const [opened, ...others] = mine();
    assert.equal(others.length, 0);
    assert.equal(opened.type, "incident.opened");
    assert.equal(opened.category, "TIMEOUT");
    assert.equal(opened.key, `${organizationId}:${workspace.integrationId}`);
    assert.ok(opened.messageId);
  });

  it("announces a change a person makes", async () => {
    const [incident] = await incidents();
    const changed = await call("PATCH", `/incidents/${incident.id}`, {
      token: workspace.token,
      body: { status: "RESOLVED" },
    });
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    await until(
      () =>
        announcements.find(
          (item) => item.incidentId === incident.id && item.type === "incident.resolved",
        ),
      "the resolved announcement",
    );
  });

  it("moves a batch that can never work to the failed events", async () => {
    const batch = batchOf([event({ integrationId: randomUUID(), statusCode: 200 })]);
    await publish(batch);
    const kept = await until(async () => {
      const list = await call("GET", "/failed-events", { token: workspace.token });
      return list.body.find((item) => item.id === batch.batchId);
    }, "the failed batch");
    assert.equal(kept.attempts, 1);
    assert.match(kept.reason, /not in this workspace/);
  });

  it("carries on after a message that is not a batch", async () => {
    await producer.send({
      topic: "integration.events",
      messages: [{ key: `${organizationId}:${workspace.integrationId}`, value: "not json" }],
    });
    await publish(batchOf([event({ operation: "after-poison", statusCode: 200 })]));
    await queue.drain();
    const { body } = await call("GET", "/health/pipeline");
    assert.equal(body.lag, 0);
  });
});
