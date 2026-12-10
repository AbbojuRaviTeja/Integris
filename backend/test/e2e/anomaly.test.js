// Behaviour that differs from an endpoint's own normal must be noticed, and clear again.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, describe, it } = require("node:test");
const { setTimeout: sleep } = require("node:timers/promises");
const { call, createWorkspace, openQueue } = require("./helpers");

const minute = 60_000;

describe("anomaly detection", () => {
  let workspace;
  let queue;

  before(async () => {
    workspace = await createWorkspace();
    queue = openQueue();
    const saved = await call("PUT", `/integrations/${workspace.integrationId}/detection`, {
      token: workspace.token,
      body: {
        // So that only the anomaly check can open incidents here.
        failuresToOpen: 1000,
        anomaly: { periodMinutes: 1, sensitivity: 3, minPeriods: 6, minCalls: 10 },
      },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
  });

  after(async () => {
    if (workspace) {
      await call("DELETE", `/integrations/${workspace.integrationId}`, { token: workspace.token });
    }
    await queue?.close();
  });

  /** Calls spread inside one past minute, `ago` minutes before the current one. */
  function period(operation, ago, calls, failures) {
    const start = (Math.floor(Date.now() / minute) - ago) * minute;
    return Array.from({ length: calls }, (_, index) => ({
      eventId: randomUUID(),
      integrationId: workspace.integrationId,
      operation,
      environment: "PRODUCTION",
      statusCode: index < failures ? 500 : 200,
      latencyMs: 100,
      timestamp: new Date(start + index * 1000).toISOString(),
    }));
  }

  async function send(events) {
    const result = await call("POST", "/events/ingest", {
      token: workspace.apiKey,
      body: { events },
    });
    assert.equal(result.status, 202, JSON.stringify(result.body));
    await queue.drain();
  }

  async function waitForIncident(title, status) {
    const deadline = Date.now() + 15_000;
    let found;
    while (Date.now() < deadline) {
      const result = await call("GET", "/incidents", { token: workspace.token });
      found = result.body.find((incident) => incident.title === title);
      if (found?.status === status) return found;
      await sleep(250);
    }
    throw new Error(`No ${status} incident "${title}": ${JSON.stringify(found)}`);
  }

  it("flags a jump in errors, then resolves it when things return to normal", async () => {
    const history = [3, 4, 5, 6, 7, 8, 9].flatMap((ago) => period("charge", ago, 12, 0));
    await send(history);
    await send(period("charge", 2, 12, 6));

    const incident = await waitForIncident("charge — unusual number of errors", "DETECTED");
    assert.equal(incident.category, "ANOMALY");
    assert.equal(incident.severity, "CRITICAL");

    await send(period("charge", 1, 12, 0));
    await waitForIncident("charge — unusual number of errors", "RESOLVED");
  });
});
