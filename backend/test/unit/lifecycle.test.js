const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { allowedTransitions, severityFor } = require("../../dist-test/incidents/lifecycle");

const ordinary = { importance: "normal", events: 5, minutes: 2, operationsAffected: 1 };

describe("severityFor", () => {
  it("keeps the usual severity for an ordinary incident", () => {
    assert.equal(severityFor("MEDIUM", ordinary), "MEDIUM");
  });

  it("raises it for important integrations and lowers it for unimportant ones", () => {
    assert.equal(severityFor("MEDIUM", { ...ordinary, importance: "critical" }), "HIGH");
    assert.equal(severityFor("MEDIUM", { ...ordinary, importance: "low" }), "LOW");
  });

  it("raises it when the problem is large, long or widespread", () => {
    assert.equal(severityFor("MEDIUM", { ...ordinary, events: 500 }), "HIGH");
    assert.equal(severityFor("MEDIUM", { ...ordinary, minutes: 90 }), "HIGH");
    assert.equal(severityFor("MEDIUM", { ...ordinary, operationsAffected: 4 }), "HIGH");
  });

  it("stays within the four levels", () => {
    assert.equal(
      severityFor("CRITICAL", { ...ordinary, importance: "critical", events: 1000 }),
      "CRITICAL",
    );
    assert.equal(severityFor("LOW", { ...ordinary, importance: "low" }), "LOW");
  });
});

describe("allowedTransitions", () => {
  it("lets a resolved incident only be reopened", () => {
    assert.deepEqual(allowedTransitions.RESOLVED, ["REOPENED"]);
  });
});
