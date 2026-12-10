// Each integration can set its own idea of what is a problem.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, describe, it } = require("node:test");
const { call, createWorkspace, openQueue } = require("./helpers");

describe("detection settings", () => {
  let workspace;
  let other;
  let queue;
  let route;

  before(async () => {
    workspace = await createWorkspace();
    other = await createWorkspace();
    queue = openQueue();
    route = `/integrations/${workspace.integrationId}/detection`;
  });

  after(async () => {
    for (const item of [workspace, other]) {
      if (item) {
        await call("DELETE", `/integrations/${item.integrationId}`, { token: item.token });
      }
    }
    await queue?.close();
  });

  const save = async (body) => {
    const result = await call("PUT", route, { token: workspace.token, body });
    assert.equal(result.status, 200, JSON.stringify(result.body));
  };

  async function send(operation, calls) {
    const started = Date.now() - calls.length * 100;
    const result = await call("POST", "/events/ingest", {
      token: workspace.apiKey,
      body: {
        events: calls.map((fields, index) => ({
          eventId: randomUUID(),
          integrationId: workspace.integrationId,
          operation,
          environment: "PRODUCTION",
          timestamp: new Date(started + index * 100).toISOString(),
          ...fields,
        })),
      },
    });
    assert.equal(result.status, 202, JSON.stringify(result.body));
    await queue.drain();
  }

  async function incidents(operation) {
    const result = await call("GET", "/incidents", { token: workspace.token });
    return result.body.filter((incident) => incident.title.startsWith(`${operation} `));
  }

  const times = (count, fields) => Array.from({ length: count }, () => ({ ...fields }));

  it("applies the integration's limits, with exceptions per operation", async () => {
    await save({
      slowCallMs: 500,
      ignoredStatusCodes: [404],
      failuresToOpen: 2,
      operations: [{ operation: "export", slowCallMs: 60_000 }],
    });
    await send("quick", times(2, { statusCode: 200, latencyMs: 800 }));
    await send("export", times(5, { statusCode: 200, latencyMs: 800 }));
    await send("lookup", times(10, { statusCode: 404 }));

    assert.equal((await incidents("quick"))[0]?.category, "HIGH_LATENCY");
    assert.equal((await incidents("export")).length, 0);
    assert.equal((await incidents("lookup")).length, 0);
  });

  it("opens one incident when the error rate passes the limit", async () => {
    // So high that single failures do not open incidents of their own.
    await save({
      failuresToOpen: 1000,
      errorRate: { percent: 30, windowMinutes: 5, minCalls: 10 },
    });
    await send("mostly-fine", [
      ...times(18, { statusCode: 200 }),
      ...times(2, { statusCode: 500 }),
    ]);
    assert.equal((await incidents("mostly-fine")).length, 0);

    await send("failing", [...times(6, { statusCode: 200 }), ...times(4, { statusCode: 500 })]);
    await send("failing", times(2, { statusCode: 500 }));
    const [incident, ...others] = await incidents("failing");
    assert.equal(others.length, 0);
    assert.equal(incident?.category, "ERROR_RATE");
    assert.equal(incident.severity, "CRITICAL");
  });

  it("waits for enough calls before judging a rate", async () => {
    await send("rare", times(3, { statusCode: 500 }));
    assert.equal((await incidents("rare")).length, 0);
  });

  it("opens an incident when the 95th percentile is too slow", async () => {
    await save({
      latency: { percentile: 95, thresholdMs: 1000, windowMinutes: 5, minCalls: 10 },
    });
    await send("search", [
      ...times(17, { statusCode: 200, latencyMs: 100 }),
      ...times(3, { statusCode: 200, latencyMs: 2000 }),
    ]);
    const [incident] = await incidents("search");
    assert.equal(incident?.title, "search — slow responses");
  });

  it("rejects settings that make no sense", async () => {
    for (const body of [
      { windowMinutes: 7 },
      { errorRate: { percent: 200, windowMinutes: 5, minCalls: 10 } },
      { ignoredStatusCodes: [200] },
      { unknown: true },
    ]) {
      const result = await call("PUT", route, { token: workspace.token, body });
      assert.equal(result.status, 400, JSON.stringify(body));
    }
  });

  it("cannot be read or changed from another workspace", async () => {
    assert.equal((await call("GET", route, { token: other.token })).status, 404);
    const changed = await call("PUT", route, { token: other.token, body: {} });
    assert.equal(changed.status, 404);
  });
});
