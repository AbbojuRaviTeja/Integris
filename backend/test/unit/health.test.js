// Unit tests for what an integration's health shows.
const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { compareHealth, integrationHealth } = require("../../dist-test/integrations/health");

const health = (status, successes, failures, openIncident = false) =>
  integrationHealth({ status, successes, failures, openIncident });

describe("integration health", () => {
  it("is not healthy when one call in four fails, even without an incident", () => {
    assert.equal(health("HEALTHY", 75, 25), "DEGRADED");
  });

  it("is failing when half the calls fail", () => {
    assert.equal(health("HEALTHY", 10, 10), "FAILING");
  });

  it("stays healthy when failures are rare", () => {
    assert.equal(health("HEALTHY", 99, 1), "HEALTHY");
  });

  it("does not judge a handful of calls", () => {
    assert.equal(health("HEALTHY", 1, 1), "HEALTHY");
  });

  it("keeps what an incident says when recent calls are fine", () => {
    assert.equal(health("FAILING", 100, 0, true), "FAILING");
    assert.equal(health("DEGRADED", 100, 0, true), "DEGRADED");
  });

  it("says there is no data for an integration nothing has been heard from", () => {
    assert.equal(health("DEGRADED", 0, 0), "NO_DATA");
    assert.equal(health("DEGRADED", 0, 0, true), "DEGRADED");
  });

  it("leaves a disabled integration disabled", () => {
    assert.equal(health("DISABLED", 0, 50), "DISABLED");
  });

  it("lists the worst first", () => {
    const rows = [
      { name: "ok", status: "HEALTHY", successRatePercent: 100 },
      { name: "new", status: "NO_DATA", successRatePercent: null },
      { name: "slow", status: "DEGRADED", successRatePercent: 90 },
      { name: "worse", status: "DEGRADED", successRatePercent: 75 },
      { name: "down", status: "FAILING", successRatePercent: 10 },
    ];
    assert.deepEqual(
      rows.sort(compareHealth).map((row) => row.name),
      ["down", "worse", "slow", "ok", "new"],
    );
  });
});
