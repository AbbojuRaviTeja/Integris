// A changed response shape must be noticed once it repeats, and only then.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, describe, it } = require("node:test");
const { call, createWorkspace, openQueue } = require("./helpers");

const text = { type: "string" };
const number = { type: "number" };
const object = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
});
const original = object({ id: number, name: text, email: text });

describe("response schema changes", () => {
  let workspace;
  let other;
  let queue;

  before(async () => {
    workspace = await createWorkspace();
    other = await createWorkspace();
    queue = openQueue();
  });

  after(async () => {
    for (const item of [workspace, other]) {
      if (item) {
        await call("DELETE", `/integrations/${item.integrationId}`, { token: item.token });
      }
    }
    await queue?.close();
  });

  async function respond(operation, ...shapes) {
    const started = Date.now() - shapes.length * 1000;
    const result = await call("POST", "/events/ingest", {
      token: workspace.apiKey,
      body: {
        events: shapes.map((responseShape, index) => ({
          eventId: randomUUID(),
          integrationId: workspace.integrationId,
          operation,
          environment: "PRODUCTION",
          statusCode: 200,
          timestamp: new Date(started + index * 1000).toISOString(),
          responseShape,
        })),
      },
    });
    assert.equal(result.status, 202, JSON.stringify(result.body));
    await queue.drain();
  }

  const times = (count, shape) => Array.from({ length: count }, () => shape);

  async function versions(operation) {
    const result = await call("GET", "/response-schemas", { token: workspace.token });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    return result.body
      .filter((version) => version.operation === operation)
      .sort((a, b) => a.version - b.version);
  }

  async function incidents(operation) {
    const result = await call("GET", "/incidents", { token: workspace.token });
    return result.body.filter((incident) => incident.title.startsWith(`${operation} `));
  }

  const expect = (operation, example, token = workspace.token) =>
    call("PUT", `/integrations/${workspace.integrationId}/expected-response`, {
      token,
      body: { operation, example },
    });

  it("compares responses with an expected one, and keeps it", async () => {
    const saved = await expect("expected", { id: 987654, name: "Ada", email: "a@example.com" });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.doesNotMatch(JSON.stringify(saved.body), /987654|Ada|example\.com/, "no values kept");

    await respond("expected", ...times(3, original));
    assert.equal((await incidents("expected")).length, 0);

    const changed = object({ id: text, name: text, email: text });
    await respond("expected", ...times(3, changed));
    await respond("expected", ...times(5, changed));
    const [incident, ...others] = await incidents("expected");
    assert.ok(incident);
    assert.equal(others.length, 0);
    const [only, ...more] = await versions("expected");
    assert.equal(more.length, 0, "what was observed did not replace it");
    assert.equal(only.pinned, true);
    assert.equal(only.status, "CURRENT");
  });

  it("explains why an example cannot be used", async () => {
    const result = await expect("expected-null", { id: null });
    assert.equal(result.status, 400);
    assert.match(result.body.message, /`id`/);
  });

  it("does not let another workspace set an expected response", async () => {
    assert.equal((await expect("expected", { id: 1 }, other.token)).status, 404);
  });

  it("opens one incident when a type change repeats", async () => {
    const changed = object({ id: text, name: text, email: text });
    await respond("type", ...times(5, original));
    await respond("type", ...times(2, changed));
    assert.equal((await incidents("type")).length, 0, "two responses are not enough");

    await respond("type", changed);
    await respond("type", ...times(3, changed));
    const [incident, ...others] = await incidents("type");
    assert.equal(others.length, 0);
    assert.equal(incident?.category, "SCHEMA_CHANGE");
    assert.equal(incident.severity, "HIGH");

    const [first, second] = await versions("type");
    assert.equal(second.version, 2);
    assert.equal(second.classification, "BREAKING");
    assert.match(second.changes[0].description, /`id` changed from number to string/);

    const compared = await call(
      "GET",
      `/response-schemas/compare?from=${first.id}&to=${second.id}`,
      { token: workspace.token },
    );
    assert.equal(compared.body.changes[0].path, "id");
  });

  it("ignores a single unusual response", async () => {
    const odd = object({ id: number });
    await respond("blip", ...times(5, original));
    await respond("blip", odd, odd, original, odd, odd, original);
    assert.equal((await versions("blip")).length, 1);
    assert.equal((await incidents("blip")).length, 0);
  });

  it("records a new field without raising an incident", async () => {
    const extended = object({ id: number, name: text, email: text, phone: text });
    await respond("extra", ...times(5, original), ...times(3, extended));
    const found = await versions("extra");
    assert.equal(found.length, 2);
    assert.equal(found[1].classification, "NON_BREAKING");
    assert.equal((await incidents("extra")).length, 0);
  });

  it("refuses a shape that carries values", async () => {
    const result = await call("POST", "/events/ingest", {
      token: workspace.apiKey,
      body: {
        events: [
          {
            eventId: randomUUID(),
            integrationId: workspace.integrationId,
            operation: "leak",
            environment: "PRODUCTION",
            responseShape: { type: "string", example: "ravi@example.com" },
          },
        ],
      },
    });
    assert.equal(result.status, 400, JSON.stringify(result.body));
  });

  it("hides schemas from other workspaces", async () => {
    const [version] = await versions("type");
    const list = await call("GET", "/response-schemas", { token: other.token });
    assert.deepEqual(list.body, []);
    const detail = await call("GET", `/response-schemas/${version.id}`, { token: other.token });
    assert.equal(detail.status, 404);
  });
});
