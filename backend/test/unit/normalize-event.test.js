// Unit tests for turning incoming events into the canonical shape.
const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { detectFailure } = require("../../dist-test/events/failure-rules");
const { normalizeEvent } = require("../../dist-test/events/normalize-event");

const integration = { id: "6f1c1c2e-0000-4000-8000-000000000001", provider: "Stripe" };
const receivedAt = new Date("2026-12-10T10:00:00.000Z");

function normalize(fields) {
  const event = {
    eventId: "event-1",
    integrationId: integration.id,
    operation: "list-customers",
    environment: "PRODUCTION",
    ...fields,
  };
  return normalizeEvent(event, {
    organizationId: "org-1",
    integration,
    failure: detectFailure(event, integration.id),
    receivedAt,
  });
}

describe("normalizeEvent", () => {
  it("fills every field for an older sender that gives only the basics", () => {
    assert.deepEqual(normalize({}), {
      schemaVersion: 1,
      eventId: "event-1",
      tenantId: "org-1",
      integrationId: integration.id,
      provider: "Stripe",
      environment: "PRODUCTION",
      operation: "list-customers",
      method: null,
      endpoint: null,
      statusCode: null,
      latencyMs: null,
      errorType: null,
      errorCategory: null,
      timestamp: "2026-12-10T10:00:00.000Z",
      traceId: null,
      sdkVersion: null,
      apiVersion: null,
    });
  });

  it("keeps the new fields, tidies values and records the failure category", () => {
    const result = normalize({
      operation: "  create-charge ",
      method: "post",
      statusCode: 502,
      timestamp: "2026-12-10T09:59:00+00:00",
      sdkVersion: "0.2.0",
      apiVersion: "2024-06-20",
    });
    assert.equal(result.operation, "create-charge");
    assert.equal(result.method, "POST");
    assert.equal(result.errorCategory, "PROVIDER_SERVER_ERROR");
    assert.equal(result.timestamp, "2026-12-10T09:59:00.000Z");
    assert.equal(result.sdkVersion, "0.2.0");
    assert.equal(result.apiVersion, "2024-06-20");
  });
});
