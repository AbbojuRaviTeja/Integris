// Unit tests for the statistics behind anomaly detection.
const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { ewma, findAnomaly, standardDeviation } = require("../../dist-test/anomaly/statistics");
const { evaluate } = require("../../dist-test/anomaly/anomaly-check");

const rule = { periodMinutes: 5, sensitivity: 3, minPeriods: 6, minCalls: 10 };
const repeat = (count, value) => Array.from({ length: count }, () => value);

describe("statistics", () => {
  it("weights recent values more heavily", () => {
    assert.equal(ewma([10, 10, 10]), 10);
    // The same values, but one history ends high and the other ends low.
    assert.ok(ewma([10, 10, 10, 20, 20, 20]) > ewma([20, 20, 20, 10, 10, 10]));
  });

  it("measures how much values vary", () => {
    assert.equal(standardDeviation([5, 5, 5]), 0);
    assert.equal(standardDeviation([2, 4, 4, 4, 5, 5, 7, 9]), 2);
  });
});

describe("findAnomaly", () => {
  it("notices errors going from 1% to 35%", () => {
    const found = findAnomaly(repeat(12, 0.01), 0.35, "error_rate", 3);
    assert.equal(found?.direction, "high");
  });

  it("ignores a change too small to matter, however unusual", () => {
    assert.equal(findAnomaly(repeat(12, 0), 0.08, "error_rate", 3), null);
    assert.equal(findAnomaly(repeat(12, 1000), 1200, "latency", 3), null);
  });

  it("allows for an endpoint that is always jumpy", () => {
    const jumpy = [0.05, 0.4, 0.1, 0.35, 0.02, 0.45, 0.1, 0.3];
    assert.equal(findAnomaly(jumpy, 0.4, "error_rate", 3), null);
  });

  it("does not mind things getting better", () => {
    assert.equal(findAnomaly(repeat(12, 0.5), 0, "error_rate", 3), null);
    assert.equal(findAnomaly(repeat(12, 2000), 100, "latency", 3), null);
  });

  it("notices traffic both rising and falling", () => {
    assert.equal(findAnomaly(repeat(12, 100), 600, "volume", 3)?.direction, "high");
    assert.equal(findAnomaly(repeat(12, 100), 0, "volume", 3)?.direction, "low");
  });
});

describe("evaluate", () => {
  const history = (calls, failures = 0) =>
    Array.from({ length: 12 }, (_, index) => ({ index, calls, failures, latency: 100 }));
  const anomalies = (periods) =>
    evaluate(periods, 12, rule)
      .filter((finding) => finding.anomaly)
      .map((finding) => finding.metric);

  it("finds nothing in a normal period", () => {
    const periods = [...history(20), { index: 12, calls: 21, failures: 0, latency: 105 }];
    assert.deepEqual(anomalies(periods), []);
  });

  it("finds errors and slowness", () => {
    const periods = [...history(20), { index: 12, calls: 20, failures: 8, latency: 900 }];
    assert.deepEqual(anomalies(periods), ["error_rate", "latency"]);
  });

  it("finds traffic stopping altogether", () => {
    assert.deepEqual(anomalies(history(20)), ["volume"]);
  });

  it("stays quiet about endpoints with little traffic", () => {
    const periods = [...history(2), { index: 12, calls: 3, failures: 3, latency: 100 }];
    assert.deepEqual(evaluate(periods, 12, rule), []);
  });

  it("waits until there is enough history", () => {
    const periods = [...history(20).slice(0, 3), { index: 3, calls: 20, failures: 20, latency: 1 }];
    assert.deepEqual(evaluate(periods, 3, rule), []);
  });
});
