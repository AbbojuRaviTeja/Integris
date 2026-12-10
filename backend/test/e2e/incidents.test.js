const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, describe, it } = require("node:test");
const { call, createWorkspace, openQueue } = require("./helpers");

describe("incident detection", () => {
  let workspace;
  let queue;

  before(async () => {
    workspace = await createWorkspace();
    queue = openQueue();
  });

  after(async () => {
    // Deleting the integration also deletes its events and incidents.
    if (workspace) {
      await call("DELETE", `/integrations/${workspace.integrationId}`, { token: workspace.token });
    }
    await queue?.close();
  });

  const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
  const event = (operation, fields) => ({
    eventId: randomUUID(),
    integrationId: workspace.integrationId,
    operation,
    environment: "PRODUCTION",
    timestamp: ago(0),
    ...fields,
  });
  const timeout = { errorType: "TIMEOUT" };

  async function send(events) {
    const result = await call("POST", "/events/ingest", {
      token: workspace.apiKey,
      body: { events },
    });
    assert.equal(result.status, 202, JSON.stringify(result.body));
    await queue.drain();
  }

  async function incidentsFor(operation) {
    const result = await call("GET", "/incidents", { token: workspace.token });
    assert.equal(result.status, 200);
    return result.body.filter((incident) => incident.title.startsWith(`${operation} `));
  }

  it("opens an incident on the third timeout and attaches the earlier ones", async () => {
    await send([event("pay", timeout), event("pay", timeout)]);
    assert.equal((await incidentsFor("pay")).length, 0);

    await send([event("pay", timeout)]);
    const [incident] = await incidentsFor("pay");
    assert.equal(incident?.status, "OPEN");
    assert.equal(incident._count.events, 3);
  });

  it("waits for the fifth authentication failure", async () => {
    await send([1, 2, 3, 4].map(() => event("sign-in", { statusCode: 401 })));
    assert.equal((await incidentsFor("sign-in")).length, 0);

    await send([event("sign-in", { statusCode: 401 })]);
    assert.equal((await incidentsFor("sign-in")).length, 1);
  });

  it("ignores failures spread over more than five minutes", async () => {
    await send([30, 20, 10].map((m) => event("spread", { ...timeout, timestamp: ago(m) })));
    assert.equal((await incidentsFor("spread")).length, 0);
  });

  it("counts each environment separately", async () => {
    await send([
      event("environments", timeout),
      event("environments", timeout),
      event("environments", { ...timeout, environment: "DEVELOPMENT" }),
    ]);
    assert.equal((await incidentsFor("environments")).length, 0);
  });

  it("resolves a quiet incident only after a successful call", async () => {
    const oldFailures = (operation) =>
      [16, 15.5, 15].map((m) => event(operation, { statusCode: 500, timestamp: ago(m) }));
    await send(oldFailures("recovers"));
    await send(oldFailures("stays-down"));
    assert.equal((await incidentsFor("recovers"))[0]?.status, "OPEN");

    await send([event("recovers", { statusCode: 200, timestamp: ago(1) })]);
    assert.equal((await incidentsFor("recovers"))[0].status, "RESOLVED");
    assert.equal((await incidentsFor("stays-down"))[0].status, "OPEN");
  });

  it("stores a resent event only once", async () => {
    const duplicate = event("resent", timeout);
    await send([duplicate]);
    await send([duplicate]);
    await send([duplicate]);
    assert.equal((await incidentsFor("resent")).length, 0);
  });
});
