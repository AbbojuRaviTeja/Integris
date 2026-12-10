const test = require("node:test");
const assert = require("node:assert/strict");
const { CircuitBreaker, CircuitOpenError } = require("../../dist-test/common/circuit-breaker");

function setup() {
  let time = 0;
  let calls = 0;
  const breaker = new CircuitBreaker(3, 1000, () => time);
  const run = (works) =>
    breaker.run(async () => {
      calls += 1;
      if (!works) throw new Error("down");
      return "ok";
    });
  return { run, wait: (ms) => (time += ms), calls: () => calls };
}

const fail = (run) => assert.rejects(run(false), /down/);

test("stops calling after several failures in a row", async () => {
  const { run, calls } = setup();
  for (let i = 0; i < 3; i += 1) await fail(run);
  await assert.rejects(run(true), CircuitOpenError);
  assert.equal(calls(), 3);
});

test("a success in between starts the count again", async () => {
  const { run } = setup();
  await fail(run);
  await fail(run);
  await run(true);
  await fail(run);
  await fail(run);
  assert.equal(await run(true), "ok");
});

test("tries once after the pause, and carries on if it works", async () => {
  const { run, wait } = setup();
  for (let i = 0; i < 3; i += 1) await fail(run);
  wait(1000);
  assert.equal(await run(true), "ok");
  assert.equal(await run(true), "ok");
});

test("pauses again if the service is still down", async () => {
  const { run, wait, calls } = setup();
  for (let i = 0; i < 3; i += 1) await fail(run);
  wait(1000);
  await fail(run);
  await assert.rejects(run(true), CircuitOpenError);
  assert.equal(calls(), 4);
});
