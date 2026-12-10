// Analytics from ClickHouse. Runs only when the API and worker have CLICKHOUSE_URL.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, describe, it } = require("node:test");
const { setTimeout: sleep } = require("node:timers/promises");
const { call, createWorkspace, openQueue } = require("./helpers");

const enabled = Boolean(process.env.CLICKHOUSE_URL);

describe("analytics", { skip: !enabled && "CLICKHOUSE_URL is not set" }, () => {
  let workspace;
  let other;
  let queue;

  // Eight successes of 100 ms and two server errors of 1000 ms.
  const events = () =>
    Array.from({ length: 10 }, (_, index) => ({
      eventId: randomUUID(),
      integrationId: workspace.integrationId,
      environment: "PRODUCTION",
      operation: "charge",
      endpoint: "/charges",
      statusCode: index < 8 ? 200 : 500,
      latencyMs: index < 8 ? 100 : 1000,
      timestamp: new Date().toISOString(),
    }));
  const sent = [];

  const get = async (path, token = workspace.token) => {
    const response = await call("GET", `/analytics/${path}`, { token });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    return response.body;
  };

  async function send(batch) {
    const response = await call("POST", "/events/ingest", {
      token: workspace.apiKey,
      body: { events: batch },
    });
    assert.equal(response.status, 202, JSON.stringify(response.body));
    await queue.drain();
  }

  /** Analytics lags behind by a few seconds. */
  async function waitForRequests(count) {
    const deadline = Date.now() + 30_000;
    let overview;
    while (Date.now() < deadline) {
      overview = await get("overview");
      if (overview.requests >= count) return overview;
      await sleep(500);
    }
    throw new Error(`Analytics never showed ${count} requests: ${JSON.stringify(overview)}`);
  }

  before(async () => {
    workspace = await createWorkspace();
    other = await createWorkspace();
    queue = openQueue();
    sent.push(...events());
    await send(sent);
  });

  after(async () => {
    await queue?.close();
    for (const item of [workspace, other]) {
      if (item) {
        await call("DELETE", `/integrations/${item.integrationId}`, { token: item.token });
      }
    }
  });

  it("totals requests, errors and latency", async () => {
    const overview = await waitForRequests(10);
    assert.equal(overview.requests, 10);
    assert.equal(overview.failures, 2);
    assert.equal(overview.errorRatePercent, 20);
    assert.equal(overview.p50LatencyMs, 100);
    assert.equal(overview.p99LatencyMs, 1000);
    assert.ok(overview.requestsPerMinute > 0);
  });

  it("breaks errors down by status code", async () => {
    const { statusCodes } = await get("errors");
    assert.deepEqual(statusCodes, [
      { statusCode: 200, requests: 8 },
      { statusCode: 500, requests: 2 },
    ]);
  });

  it("reports each provider and endpoint", async () => {
    const { providers } = await get("providers");
    assert.equal(providers.length, 1);
    assert.equal(providers[0].errorRatePercent, 20);

    const { endpoints } = await get("endpoints");
    assert.equal(endpoints.length, 1);
    assert.equal(endpoints[0].integration, "E2E integration");
    assert.equal(endpoints[0].endpoint, "/charges");
    assert.equal(endpoints[0].requests, 10);
  });

  it("shows volume and latency over time", async () => {
    for (const range of ["1h", "24h", "7d", "30d"]) {
      const volume = await get(`request-volume?range=${range}`);
      assert.equal(
        volume.points.reduce((sum, point) => sum + point.requests, 0),
        10,
        range,
      );
    }
    const { points } = await get("latency?range=1h");
    assert.ok(points.some((point) => point.p95LatencyMs > 100));
  });

  it("counts an event once even if it is copied twice", async () => {
    const { ClickHouseService } = require("../../dist-test/analytics/clickhouse.service");
    const { toAnalyticsEvent } = require("../../dist-test/analytics/analytics-event");
    const { body } = await call("GET", "/organization", { token: workspace.token });
    const { providers } = await get("providers");
    const clickhouse = new ClickHouseService();
    try {
      await clickhouse.insertEvents(
        sent.map((event) =>
          toAnalyticsEvent({
            ...event,
            tenantId: body.id,
            provider: providers[0].provider,
            method: null,
            errorType: null,
          }),
        ),
      );
    } finally {
      await clickhouse.onModuleDestroy();
    }
    const overview = await get("overview");
    assert.equal(overview.requests, 10);
    assert.equal(overview.failures, 2);
  });

  it("shows another workspace nothing", async () => {
    const overview = await get("overview", other.token);
    assert.equal(overview.requests, 0);
    assert.equal(overview.errorRatePercent, null);
    assert.equal(overview.p95LatencyMs, null);
    assert.deepEqual((await get("endpoints", other.token)).endpoints, []);
    assert.deepEqual((await get("errors", other.token)).statusCodes, []);
  });

  it("keeps environments apart", async () => {
    assert.equal((await get("overview?environment=STAGING")).requests, 0);
  });

  it("rejects a range it does not offer", async () => {
    const response = await call("GET", "/analytics/overview?range=1y", { token: workspace.token });
    assert.equal(response.status, 400);
    assert.equal((await call("GET", "/analytics/overview")).status, 401);
  });
});
