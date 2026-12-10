// The whole path of one problem: an application using the SDK, the API, the queue (Redis or
// Kafka), the worker, detection, the database and what the dashboard reads.
const assert = require("node:assert/strict");
const { after, before, describe, it } = require("node:test");
const { call, createWorkspace, openQueue } = require("./helpers");
// Build it first: pnpm --filter @integris/sdk-node build
const { IntegrisClient } = require("../../../packages/sdk-node/dist/index.js");

const apiUrl = process.env.API_URL ?? `http://localhost:${process.env.API_PORT ?? 3001}/v1`;

describe("from the SDK to the dashboard", () => {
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

  it("shows an application's failing calls as an incident", async () => {
    const dropped = [];
    const client = new IntegrisClient({
      apiKey: workspace.apiKey,
      baseUrl: apiUrl.replace(/\/v1$/, ""),
      integrationId: workspace.integrationId,
      environment: "PRODUCTION",
      onError: (error) => dropped.push(error.message),
    });
    const charge = (status) =>
      client.monitor(
        { operation: "create-charge", method: "POST", endpoint: "/v1/charges" },
        async () => ({ status }),
      );

    for (const status of [200, 200, 503, 503, 503]) await charge(status);
    await client.shutdown();
    assert.deepEqual(dropped, []);
    await queue.drain();

    const summary = await call("GET", "/dashboard/summary", { token: workspace.token });
    assert.equal(summary.status, 200, JSON.stringify(summary.body));
    assert.equal(summary.body.metrics.requestCount, 5);
    assert.equal(summary.body.metrics.errorRatePercent, 60);
    assert.equal(summary.body.metrics.activeIncidents, 1);
    assert.equal(summary.body.incidents[0].eventCount, 3);
    assert.match(summary.body.incidents[0].title, /^create-charge /);
  });
});
