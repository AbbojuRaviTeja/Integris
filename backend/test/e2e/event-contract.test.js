// The ingestion API must keep accepting older senders as the event format grows.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, describe, it } = require("node:test");
const { call, createWorkspace, openQueue } = require("./helpers");

describe("event format", () => {
  let workspace;
  let queue;

  before(async () => {
    workspace = await createWorkspace();
    queue = openQueue();
  });

  after(async () => {
    if (workspace) {
      await call("DELETE", `/integrations/${workspace.integrationId}`, { token: workspace.token });
    }
    await queue?.close();
  });

  const send = (fields) =>
    call("POST", "/events/ingest", {
      token: workspace.apiKey,
      body: {
        events: [
          {
            eventId: randomUUID(),
            integrationId: workspace.integrationId,
            operation: "versioned",
            environment: "PRODUCTION",
            errorType: "TIMEOUT",
            ...fields,
          },
        ],
      },
    });

  it("accepts events from older and newer SDKs and processes them together", async () => {
    const current = { schemaVersion: 1, sdkVersion: "0.2.0", apiVersion: "2024-06-20" };
    for (const fields of [{}, {}, current]) {
      const result = await send(fields);
      assert.equal(result.status, 202, JSON.stringify(result.body));
    }
    await queue.drain();

    const incidents = await call("GET", "/incidents", { token: workspace.token });
    const incident = incidents.body.find((item) => item.title.startsWith("versioned "));
    assert.equal(incident?._count.events, 3);
  });

  it("rejects a schema version it does not understand", async () => {
    const result = await send({ schemaVersion: 2 });
    assert.equal(result.status, 400, JSON.stringify(result.body));
  });

  it("still rejects unknown fields, so bodies cannot be sent by accident", async () => {
    const result = await send({ responseBody: "secret" });
    assert.equal(result.status, 400, JSON.stringify(result.body));
  });
});
