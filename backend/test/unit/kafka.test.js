const test = require("node:test");
const assert = require("node:assert/strict");
const { maxAttempts, retryDelayMs } = require("../../dist-test/kafka/retry-policy");
const {
  batchesByIntegration,
  batchMessage,
  parseBatch,
} = require("../../dist-test/kafka/batch-message");

const apiKey = { id: "key", organizationId: "org", integrationId: null, scopes: [] };
const event = (integrationId, eventId) => ({ integrationId, eventId });

test("waits longer after each failure, then gives up", () => {
  const delays = Array.from({ length: maxAttempts }, (_, index) => retryDelayMs(index + 1, 0));
  assert.deepEqual(delays, [1000, 2000, 4000, 8000, 16000, 32000, 60000, null]);
});

test("jitter shortens a wait by up to half", () => {
  assert.equal(retryDelayMs(3, 0.999999), 2000);
  assert.equal(retryDelayMs(3, 0.5), 3000);
});

test("splits a request into one batch per integration, keeping the order", () => {
  const batches = batchesByIntegration(apiKey, [event("a", "1"), event("b", "2"), event("a", "3")]);
  assert.deepEqual(
    batches.map((batch) => batch.events.map((item) => item.eventId)),
    [["1", "3"], ["2"]],
  );
  assert.notEqual(batches[0].batchId, batches[1].batchId);
});

test("keys a message by workspace and integration", () => {
  const [batch] = batchesByIntegration(apiKey, [event("a", "1")]);
  const message = batchMessage(batch);
  assert.equal(message.key, "org:a");
  assert.deepEqual(parseBatch(message.value), batch);
});

test("rejects messages that are not batches", () => {
  for (const value of ["", "not json", "null", "{}", '{"batchId":"x"}']) {
    assert.equal(parseBatch(value), null, value);
  }
});
