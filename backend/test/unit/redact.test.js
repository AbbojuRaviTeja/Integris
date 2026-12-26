const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { redact } = require("../../dist-test/observability/logger");

describe("log redaction", () => {
  const cases = [
    ["Authorization: Bearer abcdef1234567890", /abcdef1234567890/],
    ["key integris_live_AbCdEf1234567890xyz used", /AbCdEf1234567890xyz/],
    ["token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJl here", /eyJhbGci/],
    ['{"password":"hunter2-is-bad"}', /hunter2/],
    ["password=hunter2&x=1", /hunter2/],
    ["postgres://integris_app:s3cr3tpw@db:5432/integris", /s3cr3tpw/],
    ["https://hooks.slack.com/services/T000/B000/XXXXXXXX", /XXXXXXXX/],
    ["secret whsec_abcdef123456", /abcdef123456/],
    ["sk_live_abc123def456", /abc123def456/],
  ];
  for (const [input, secret] of cases) {
    it(`removes the secret from: ${input.slice(0, 40)}`, () => {
      const out = redact(input);
      assert.doesNotMatch(out, secret);
      assert.match(out, /redacted/);
    });
  }
  it("leaves ordinary text alone", () => {
    const text = "Job 42 processed: 3 events for integration Stripe";
    assert.equal(redact(text), text);
  });
});
