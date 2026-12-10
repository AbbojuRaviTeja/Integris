// The Redis cache: on its own, and through the API. Needs Redis, the API and the worker.
const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");
const { call, createWorkspace, openQueue } = require("./helpers");
const { CacheService } = require("../../dist-test/cache/cache.service");

const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
const caches = [];

/** Stands in for one running API process. */
function newCache(url = redisUrl) {
  const cache = new CacheService({ get: () => url });
  caches.push(cache);
  return cache;
}

function counter(value = "answer", delayMs = 0) {
  const load = async () => {
    load.calls += 1;
    const call = load.calls;
    await sleep(delayMs);
    return { value, call };
  };
  load.calls = 0;
  return load;
}

test.after(() => caches.forEach((cache) => cache.onModuleDestroy()));

test("the second read comes from the cache until it is invalidated", async () => {
  const cache = newCache();
  const organization = randomUUID();
  const load = counter();
  const read = () => cache.remember(organization, "dashboard", "x", 30, load);

  assert.equal((await read()).call, 1);
  assert.equal((await read()).call, 1);
  await cache.invalidate(organization, "dashboard");
  assert.equal((await read()).call, 2);
  assert.equal(load.calls, 2);
});

test("one workspace never sees another's entry", async () => {
  const cache = newCache();
  const read = (organization) =>
    cache.remember(organization, "dashboard", "x", 30, async () => organization);
  const [first, second] = [randomUUID(), randomUUID()];
  assert.equal(await read(first), first);
  assert.equal(await read(second), second);
});

test("an entry expires on its own", async () => {
  const cache = newCache();
  const organization = randomUUID();
  const load = counter();
  const read = () => cache.remember(organization, "dashboard", "x", 1, load);
  await read();
  await sleep(1300);
  await read();
  assert.equal(load.calls, 2);
});

test("many requests at once, in two processes, rebuild an entry only once", async () => {
  const processes = [newCache(), newCache()];
  const organization = randomUUID();
  const load = counter("slow", 300);
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      processes[index % 2].remember(organization, "dashboard", "x", 30, load),
    ),
  );
  assert.equal(load.calls, 1);
  assert.ok(results.every((result) => result.call === 1));
});

test("a value loaded before an invalidation is not served after it", async () => {
  const cache = newCache();
  const organization = randomUUID();
  let release;
  const slow = cache.remember(organization, "dashboard", "x", 30, () => {
    return new Promise((resolve) => (release = () => resolve("old")));
  });
  while (!release) await sleep(10);
  // The data changes while the slow request is still reading the old version.
  await cache.invalidate(organization, "dashboard");
  release();
  assert.equal(await slow, "old");
  assert.equal(await cache.remember(organization, "dashboard", "x", 30, async () => "new"), "new");
});

test("without Redis every read goes to the database", async () => {
  // Nothing listens on port 1.
  const cache = newCache("redis://127.0.0.1:1");
  const load = counter();
  const read = () => cache.remember(randomUUID(), "dashboard", "x", 30, load);
  assert.equal((await read()).value, "answer");
  assert.equal((await read()).value, "answer");
  assert.equal(load.calls, 2);
  await cache.invalidate(randomUUID(), "dashboard");
});

test("a failing load is not cached", async () => {
  const cache = newCache();
  const organization = randomUUID();
  const read = (load) => cache.remember(organization, "dashboard", "x", 30, load);
  await assert.rejects(
    read(async () => {
      throw new Error("database down");
    }),
    /database down/,
  );
  assert.equal(await read(async () => "recovered"), "recovered");
});

test("changes show up straight away through the API", async () => {
  const { token, apiKey, integrationId } = await createWorkspace();
  const queue = openQueue();
  const summary = async () =>
    (await call("GET", "/dashboard/summary", { token })).body.metrics.totalIntegrations;
  const send = (id) =>
    call("POST", "/events/ingest", {
      token: apiKey,
      body: {
        events: [
          {
            eventId: randomUUID(),
            integrationId: id,
            environment: "PRODUCTION",
            operation: "cache.check",
            statusCode: 200,
          },
        ],
      },
    });

  try {
    assert.equal(await summary(), 1);
    // Fills the cached list of integration IDs.
    assert.equal((await send(integrationId)).status, 202);

    const providers = await call("GET", "/integrations/providers", { token });
    const provider = providers.body[0].name ?? providers.body[0];
    const added = await call("POST", "/integrations", {
      token,
      body: { name: "Second", provider, environment: "PRODUCTION" },
    });
    assert.equal(added.status, 201);
    assert.equal(await summary(), 2);
    assert.equal((await send(added.body.id)).status, 202);
    await queue.drain();

    assert.equal((await call("DELETE", `/integrations/${added.body.id}`, { token })).status, 204);
    assert.equal(await summary(), 1);
    assert.equal((await send(added.body.id)).status, 400);
  } finally {
    await queue.close();
  }
});
