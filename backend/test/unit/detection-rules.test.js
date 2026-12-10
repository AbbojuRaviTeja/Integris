const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { defaultRules, rulesFor } = require("../../dist-test/detection/rules");
const { detectFailure } = require("../../dist-test/events/failure-rules");

const integrationId = "6f1c1c2e-0000-4000-8000-000000000001";
const category = (fields, rules) =>
  detectFailure(
    { eventId: "e", integrationId, operation: "find", environment: "PRODUCTION", ...fields },
    integrationId,
    rules,
  )?.category ?? null;

describe("rulesFor", () => {
  it("uses the defaults when nothing is set", () => {
    assert.deepEqual(rulesFor(undefined, "find"), defaultRules);
  });

  it("lets an operation override the integration, and only for itself", () => {
    const settings = {
      slowCallMs: 1000,
      windowMinutes: 15,
      operations: [{ operation: "Export", slowCallMs: 60_000 }],
    };
    assert.equal(rulesFor(settings, "export").slowCallMs, 60_000);
    assert.equal(rulesFor(settings, "export").windowMinutes, 15);
    assert.equal(rulesFor(settings, "find").slowCallMs, 1000);
  });
});

describe("detectFailure with chosen limits", () => {
  it("uses the chosen idea of slow", () => {
    assert.equal(category({ statusCode: 200, latencyMs: 800 }), null);
    assert.equal(
      category({ statusCode: 200, latencyMs: 800 }, rulesFor({ slowCallMs: 500 }, "find")),
      "HIGH_LATENCY",
    );
  });

  it("does not count a status the workspace expects", () => {
    const rules = rulesFor({ ignoredStatusCodes: [404] }, "find");
    assert.equal(category({ statusCode: 404 }), "UNEXPECTED_STATUS");
    assert.equal(category({ statusCode: 404 }, rules), null);
    assert.equal(category({ statusCode: 500 }, rules), "PROVIDER_SERVER_ERROR");
  });
});
