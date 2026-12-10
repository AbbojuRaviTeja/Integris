// Checks that each scenario really produces the failure it claims to. Integris is replaced
// by a recorder, so nothing else needs to be running.
const assert = require("node:assert/strict");
const { after, before, describe, it } = require("node:test");
const { runScenario } = require("../dist/controllers/run-scenario");
const { findScenario, scenarios } = require("../dist/scenarios");
const { startSimulator } = require("../dist/server");

describe("simulator scenarios", () => {
  let simulator;

  before(async () => {
    simulator = await startSimulator();
  });
  after(() => simulator.close());

  /** Runs a scenario and returns the events it would have sent to Integris. */
  async function run(name) {
    const events = [];
    const result = await runScenario(findScenario(name), simulator.url, {
      apiKey: "test",
      baseUrl: "http://integris.test",
      integrationId: "5f0c2a8e-0000-4000-8000-000000000000",
      fetch: async (_url, init) => {
        events.push(...JSON.parse(init.body).events);
        return new Response("{}", { status: 202 });
      },
    });
    assert.equal(result.undelivered, 0);
    return events;
  }

  for (const code of [401, 403, 429, 500, 502, 503, 504]) {
    it(`http-${code} reports status ${code}`, async () => {
      const events = await run(`http-${code}`);
      assert.equal(events.length, 5);
      assert.ok(events.every((event) => event.statusCode === code));
    });
  }

  for (const [name, errorType] of [
    ["timeout", "TIMEOUT"],
    ["dns-failure", "DNS_ERROR"],
    ["connection-reset", "CONNECTION_ERROR"],
    ["tls-failure", "TLS_ERROR"],
  ]) {
    it(`${name} reports ${errorType}`, async () => {
      const events = await run(name);
      assert.deepEqual(
        events.map((event) => event.errorType),
        [errorType, errorType, errorType],
      );
    });
  }

  it("high-latency reports slow successful calls", async () => {
    const events = await run("high-latency");
    assert.ok(events.every((event) => event.statusCode === 200 && event.latencyMs >= 3000));
  });

  it("error-spike fails 7 of 20 calls", async () => {
    const events = await run("error-spike");
    assert.equal(events.length, 20);
    assert.equal(events.filter((event) => event.statusCode === 500).length, 7);
  });

  it("duplicate-events sends the same event IDs twice", async () => {
    const events = await run("duplicate-events");
    assert.equal(events.length, 6);
    assert.equal(new Set(events.map((event) => event.eventId)).size, 3);
  });

  it("delayed-events dates calls twenty minutes back", async () => {
    const events = await run("delayed-events");
    assert.ok(events.every((event) => Date.now() - Date.parse(event.timestamp) >= 19 * 60_000));
  });

  it("changes the response shape in each data scenario", async () => {
    const read = async (name, call = 5) =>
      (await fetch(`${simulator.url}/provider/${name}?call=${call}`)).json();
    const normal = await read("type-change", 0);
    assert.equal(typeof normal.id, "number");
    assert.equal((await read("missing-field")).email, undefined);
    assert.equal((await read("renamed-field")).full_name, normal.name);
    assert.equal(typeof (await read("type-change")).id, "string");
    assert.equal(typeof (await read("nested-change")).address, "string");
    assert.equal(typeof (await read("array-change")).tags[0], "object");
  });

  it("lists every scenario over HTTP, and refuses to run one without an API key", async () => {
    const list = await (await fetch(`${simulator.url}/scenarios`)).json();
    assert.equal(list.length, scenarios.length);
    const refused = await fetch(`${simulator.url}/scenarios/http-500/run`, { method: "POST" });
    assert.equal(refused.status, 409);
  });
});

describe("what the simulator reports about responses", () => {
  it("describes the old shape, then the new one, without values", async () => {
    const simulator = await startSimulator();
    const events = [];
    try {
      await runScenario(findScenario("type-change"), simulator.url, {
        apiKey: "test",
        baseUrl: "http://integris.test",
        integrationId: "5f0c2a8e-0000-4000-8000-000000000000",
        fetch: async (_url, init) => {
          events.push(...JSON.parse(init.body).events);
          return new Response("{}", { status: 202 });
        },
      });
    } finally {
      await simulator.close();
    }
    events.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    assert.deepEqual(
      events.map((event) => event.responseShape.properties.id.type),
      [...Array(5).fill("number"), ...Array(5).fill("string")],
    );
    assert.doesNotMatch(JSON.stringify(events), /ravi/i);
  });
});
