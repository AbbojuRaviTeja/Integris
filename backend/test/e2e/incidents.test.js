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
    assert.equal(incident?.status, "DETECTED");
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

  it("resolves a quiet incident only after several successful calls", async () => {
    const oldFailures = (operation) =>
      [16, 15.5, 15].map((m) => event(operation, { statusCode: 500, timestamp: ago(m) }));
    await send(oldFailures("recovers"));
    await send(oldFailures("stays-down"));
    assert.equal((await incidentsFor("recovers"))[0]?.status, "DETECTED");

    const success = (minutes) => event("recovers", { statusCode: 200, timestamp: ago(minutes) });
    await send([success(3)]);
    assert.equal((await incidentsFor("recovers"))[0].status, "DETECTED", "one is not enough");
    await send([success(2), success(1)]);
    assert.equal((await incidentsFor("recovers"))[0].status, "RESOLVED");
    assert.equal((await incidentsFor("stays-down"))[0].status, "DETECTED");
  });

  it("reopens an incident when the problem comes straight back", async () => {
    await send([1, 2, 3].map(() => event("flapping", timeout)));
    const [incident] = await incidentsFor("flapping");
    const resolved = await call("PATCH", `/incidents/${incident.id}`, {
      token: workspace.token,
      body: { status: "RESOLVED" },
    });
    assert.equal(resolved.status, 200, JSON.stringify(resolved.body));

    await send([1, 2, 3].map(() => event("flapping", timeout)));
    const [again, ...others] = await incidentsFor("flapping");
    assert.equal(others.length, 0);
    assert.equal(again.id, incident.id);
    assert.equal(again.status, "REOPENED");
    assert.equal(again._count.events, 6);
  });

  it("counts an event repeated inside one batch only once", async () => {
    const same = event("repeated", timeout);
    await send([same, same, same]);
    assert.equal((await incidentsFor("repeated")).length, 0);
  });

  it("creates one incident when many batches arrive at once", async () => {
    const batches = Array.from({ length: 10 }, () =>
      call("POST", "/events/ingest", {
        token: workspace.apiKey,
        body: { events: [1, 2, 3].map(() => event("stampede", timeout)) },
      }),
    );
    for (const result of await Promise.all(batches)) assert.equal(result.status, 202);
    await queue.drain();

    const found = await incidentsFor("stampede");
    assert.equal(found.length, 1);
    assert.equal(found[0]._count.events, 30);
  });

  it("does not deadlock when batches report several failures in different orders", async () => {
    const operations = ["lock-a", "lock-b", "lock-c", "lock-d"];
    const batches = Array.from({ length: 20 }, (_, index) => {
      // Each batch meets the operations in a different order.
      const order = operations.map((_, step) => operations[(index + step) % operations.length]);
      if (index % 2) order.reverse();
      return call("POST", "/events/ingest", {
        token: workspace.apiKey,
        body: { events: order.flatMap((name) => [1, 2, 3].map(() => event(name, timeout))) },
      });
    });
    for (const result of await Promise.all(batches)) assert.equal(result.status, 202);
    // A deadlocked batch waits to be retried, so its events would be missing here.
    await queue.drain();

    for (const operation of operations) {
      const found = await incidentsFor(operation);
      assert.equal(found.length, 1);
      assert.equal(found[0]._count.events, 60);
    }
  });

  it("only moves between stages that make sense", async () => {
    await send([1, 2, 3].map(() => event("stages", timeout)));
    const [incident] = await incidentsFor("stages");
    const move = (status) =>
      call("PATCH", `/incidents/${incident.id}`, { token: workspace.token, body: { status } });

    assert.equal((await move("REOPENED")).status, 400);
    assert.equal((await move("INVESTIGATING")).status, 200);
    assert.equal((await move("IDENTIFIED")).status, 200);
    assert.equal((await move("DETECTED")).status, 400);
    assert.equal((await move("RESOLVED")).status, 200);
    assert.equal((await move("INVESTIGATING")).status, 400);
    assert.equal((await move("REOPENED")).status, 200);
  });

  it("summarizes everything that happened in an incident", async () => {
    await send([500, 502, 502].map((statusCode) => event("summary", { statusCode })));
    const [incident] = await incidentsFor("summary");
    const detail = await call("GET", `/incidents/${incident.id}`, { token: workspace.token });

    assert.deepEqual(detail.body.summary.results, [
      { result: "HTTP 502", count: 2 },
      { result: "HTTP 500", count: 1 },
    ]);
    assert.equal(detail.body.summary.endpoints[0].operation, "summary");
    assert.deepEqual(detail.body.summary.recovery, { successesSince: 0, needed: 3 });
  });

  it("stores a resent event only once", async () => {
    const duplicate = event("resent", timeout);
    await send([duplicate]);
    await send([duplicate]);
    await send([duplicate]);
    assert.equal((await incidentsFor("resent")).length, 0);
  });
});
