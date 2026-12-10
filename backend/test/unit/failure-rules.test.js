// Unit tests for the failure detection rules. They need no database or Redis.
const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  detectFailure,
  failureThresholds,
  reachesThreshold,
  targetKey,
} = require("../../dist-test/events/failure-rules");

const integrationId = "6f1c1c2e-0000-4000-8000-000000000001";
const event = (fields) => ({
  eventId: "event-1",
  integrationId,
  operation: "list-customers",
  environment: "PRODUCTION",
  ...fields,
});
const category = (fields) => detectFailure(event(fields), integrationId)?.category ?? null;

describe("detectFailure", () => {
  const cases = [
    [{ statusCode: 401 }, "AUTHENTICATION"],
    [{ statusCode: 403 }, "PERMISSION"],
    [{ statusCode: 429 }, "RATE_LIMIT"],
    [{ statusCode: 500 }, "PROVIDER_SERVER_ERROR"],
    [{ statusCode: 404 }, "UNEXPECTED_STATUS"],
    [{ errorType: "TIMEOUT" }, "TIMEOUT"],
    [{ errorType: "DNS_FAILURE" }, "DNS"],
    [{ errorType: "TLS_ERROR" }, "TLS"],
    [{ errorType: "ECONNRESET" }, "CONNECTION"],
    [{ errorType: "SOMETHING_ELSE" }, "UNKNOWN"],
    [{ statusCode: 200, latencyMs: 3000 }, "HIGH_LATENCY"],
  ];

  for (const [fields, expected] of cases) {
    it(`classifies ${JSON.stringify(fields)} as ${expected}`, () => {
      assert.equal(category(fields), expected);
    });
  }

  it("ignores a successful, fast call", () => {
    assert.equal(category({ statusCode: 200, latencyMs: 120 }), null);
  });

  it("groups failures separately for each environment", () => {
    const production = detectFailure(event({ statusCode: 500 }), integrationId);
    const development = detectFailure(
      event({ statusCode: 500, environment: "DEVELOPMENT" }),
      integrationId,
    );
    assert.notEqual(production.groupKey, development.groupKey);
  });
});

describe("thresholds", () => {
  const minutes = (...values) => values.map((value) => new Date(value * 60_000));

  it("needs 3 for outages and 5 for authentication errors", () => {
    assert.equal(failureThresholds.TIMEOUT, 3);
    assert.equal(failureThresholds.PROVIDER_SERVER_ERROR, 3);
    assert.equal(failureThresholds.AUTHENTICATION, 5);
  });

  it("is not reached below the required count", () => {
    assert.equal(reachesThreshold(minutes(0, 1), 3), false);
  });

  it("is reached when enough failures fall within five minutes", () => {
    assert.equal(reachesThreshold(minutes(0, 2, 5), 3), true);
  });

  it("is not reached when failures are spread too far apart", () => {
    assert.equal(reachesThreshold(minutes(0, 4, 8), 3), false);
  });

  it("finds a burst after an older failure", () => {
    assert.equal(reachesThreshold(minutes(0, 20, 21, 22), 3), true);
  });
});

describe("targetKey", () => {
  it("matches a success to a failure regardless of case and spacing", () => {
    assert.equal(
      targetKey(integrationId, "PRODUCTION", "List-Customers ", "/v1/Customers"),
      targetKey(integrationId, "PRODUCTION", "list-customers", "/v1/customers"),
    );
  });
});
