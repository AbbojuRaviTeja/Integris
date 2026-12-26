const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  atLeast,
  emailBody,
  headline,
  isSlackWebhookUrl,
  signWebhook,
  slackBody,
  verifyWebhook,
} = require("../../dist-test/notifications/messages");

const incident = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Provider returns 500",
  severity: "HIGH",
  status: "DETECTED",
  category: "PROVIDER_SERVER_ERROR",
  environment: "PRODUCTION",
  integrationName: "Stripe",
  firstSeenAt: "2026-12-20T10:00:00.000Z",
  resolvedAt: null,
};

describe("webhook signatures", () => {
  const body = JSON.stringify({ hello: "world" });
  it("verifies what it signed", () => {
    assert.equal(verifyWebhook("secret", body, signWebhook("secret", body)), true);
  });
  it("rejects a changed body, another secret, a malformed header", () => {
    const header = signWebhook("secret", body);
    assert.equal(verifyWebhook("secret", body + " ", header), false);
    assert.equal(verifyWebhook("other", body, header), false);
    assert.equal(verifyWebhook("secret", body, "garbage"), false);
    assert.equal(verifyWebhook("secret", body, "t=1,v1=zz"), false);
  });
  it("rejects old timestamps so a captured request cannot be replayed", () => {
    const old = signWebhook("secret", body, 1_000_000);
    assert.equal(verifyWebhook("secret", body, old, 300, 1_000_000 + 301), false);
    assert.equal(verifyWebhook("secret", body, old, 300, 1_000_000 + 299), true);
  });
});

describe("messages", () => {
  it("writes a readable headline and link", () => {
    assert.equal(
      headline("incident.opened", incident),
      "Incident opened: Provider returns 500 (Stripe, production, high)",
    );
    assert.match(slackBody("incident.resolved", incident, "https://x/i/1").text, /https:\/\/x\/i\/1$/);
    assert.match(emailBody("incident.opened", incident, "https://x/i/1").subject, /^\[Integris\]/);
  });
  it("compares severity", () => {
    assert.equal(atLeast("HIGH", "MEDIUM"), true);
    assert.equal(atLeast("LOW", "MEDIUM"), false);
    assert.equal(atLeast("LOW", null), true);
  });
  it("accepts only Slack's webhook host", () => {
    assert.equal(isSlackWebhookUrl("https://hooks.slack.com/services/T/B/x"), true);
    assert.equal(isSlackWebhookUrl("https://hooks.slack.com.evil.example/x"), false);
    assert.equal(isSlackWebhookUrl("http://hooks.slack.com/x"), false);
    assert.equal(isSlackWebhookUrl("nope"), false);
  });
});
