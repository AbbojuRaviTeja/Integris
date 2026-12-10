const assert = require("node:assert/strict");
const { test } = require("node:test");
const { IntegrisClient, classifyError, sanitizeEndpoint } = require("../dist/index.js");

/** Fake API that answers with the given statuses in turn, then keeps returning the last one. */
function fakeApi(...statuses) {
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url, headers: init.headers, events: JSON.parse(init.body).events });
    const status = statuses.length > 1 ? statuses.shift() : (statuses[0] ?? 201);
    return new Response("{}", { status });
  };
  return { requests, fetch };
}

function client(api, options = {}) {
  return new IntegrisClient({
    apiKey: "integris_live_test",
    baseUrl: "http://api.test/",
    integrationId: "5f0c2a8e-0000-4000-8000-000000000000",
    environment: "DEVELOPMENT",
    retryDelayMs: 1,
    fetch: api.fetch,
    ...options,
  });
}

test("sanitizeEndpoint removes hosts, queries, IDs and secrets", () => {
  assert.equal(
    sanitizeEndpoint("https://user:pass@api.example.com/v1/charges?key=secret#x"),
    "/v1/charges",
  );
  assert.equal(sanitizeEndpoint("/users/123456/orders"), "/users/:id/orders");
  assert.equal(sanitizeEndpoint("/users/jo@example.com"), "/users/:redacted");
  assert.equal(sanitizeEndpoint("/keys/sk_live_4eC39HqLyjWZ"), "/keys/:redacted");
});

test("classifyError reads the network cause", () => {
  assert.equal(classifyError({ name: "TimeoutError" }), "TIMEOUT");
  assert.equal(classifyError(new TypeError("x", { cause: { code: "ENOTFOUND" } })), "DNS_ERROR");
  assert.equal(classifyError({ code: "ECONNREFUSED" }), "CONNECTION_ERROR");
  assert.equal(classifyError(new Error("boom")), "UNKNOWN_ERROR");
});

test("sends events in batches", async () => {
  const api = fakeApi(201);
  const sdk = client(api, { batchSize: 2 });
  for (let index = 0; index < 5; index += 1) sdk.capture({ operation: `op-${index}` });
  await sdk.shutdown();
  assert.deepEqual(
    api.requests.map((request) => request.events.length),
    [2, 2, 1],
  );
  assert.equal(api.requests[0].url, "http://api.test/v1/events/ingest");
  assert.equal(api.requests[0].headers.authorization, "Bearer integris_live_test");
});

test("retries server errors with the same event IDs", async () => {
  const api = fakeApi(500, 429, 201);
  const sdk = client(api);
  sdk.capture({ operation: "charge" });
  await sdk.shutdown();
  assert.equal(api.requests.length, 3);
  assert.equal(new Set(api.requests.map((request) => request.events[0].eventId)).size, 1);
  assert.equal(sdk.pending, 0);
});

test("keeps events while the API is down and sends them later", async () => {
  const api = fakeApi(503, 503, 201);
  const sdk = client(api, { maxRetries: 1 });
  sdk.capture({ operation: "charge" });
  await sdk.flush();
  assert.equal(sdk.pending, 1);
  await sdk.shutdown();
  assert.equal(sdk.pending, 0);
});

test("drops the oldest events when the buffer is full", async () => {
  const api = fakeApi(201);
  const sdk = client(api, { maxQueueSize: 2 });
  for (const operation of ["a", "b", "c"]) sdk.capture({ operation });
  await sdk.shutdown();
  assert.deepEqual(
    api.requests[0].events.map((event) => event.operation),
    ["b", "c"],
  );
});

test("does not retry rejected requests", async () => {
  const api = fakeApi(401);
  const dropped = [];
  const sdk = client(api, { onError: (_error, count) => dropped.push(count) });
  sdk.capture({ operation: "charge" });
  await sdk.shutdown();
  assert.equal(api.requests.length, 1);
  assert.deepEqual(dropped, [1]);
});

test("monitor records results and errors without changing them", async () => {
  const api = fakeApi(201);
  const sdk = client(api);
  const response = new Response("ok", { status: 429 });
  assert.equal(await sdk.monitor({ operation: "list" }, async () => response), response);
  const failure = Object.assign(new Error("secret detail"), { code: "ECONNRESET" });
  await assert.rejects(
    sdk.monitor({ operation: "send" }, async () => {
      throw failure;
    }),
    (error) => error === failure,
  );
  await sdk.shutdown();
  const [first, second] = api.requests[0].events;
  assert.equal(first.statusCode, 429);
  assert.equal(second.errorType, "CONNECTION_ERROR");
  assert.ok(!JSON.stringify(api.requests).includes("secret detail"));
});

test("marks events with the schema, SDK and API versions", async () => {
  const api = fakeApi(201);
  const sdk = client(api);
  sdk.capture({ operation: "list-customers", apiVersion: "2024-06-20" });
  await sdk.shutdown();
  const [event] = api.requests[0].events;
  assert.equal(event.schemaVersion, 1);
  assert.equal(event.sdkVersion, require("../package.json").version);
  assert.equal(event.apiVersion, "2024-06-20");
});

const jsonResponse = (body) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

test("sends the shape of a response, never its values", async () => {
  const api = fakeApi(201);
  const sdk = client(api, { captureResponseShape: true });
  const result = await sdk.monitor({ operation: "get-customer" }, async () =>
    jsonResponse({
      id: 101,
      email: "ravi@example.com",
      tags: ["vip", null],
      balances: { "jo@example.com": 5 },
    }),
  );
  // The caller can still read the body.
  assert.equal((await result.json()).id, 101);
  await sdk.shutdown();

  const [event] = api.requests[0].events;
  assert.deepEqual(event.responseShape.properties.id, { type: "number" });
  assert.deepEqual(event.responseShape.properties.tags.items, { type: ["null", "string"] });
  assert.deepEqual(Object.keys(event.responseShape.properties.balances.properties), ["*"]);
  assert.doesNotMatch(JSON.stringify(event.responseShape), /ravi|jo@|vip|101/);
});

test("does not look at responses unless asked to", async () => {
  const api = fakeApi(201);
  const sdk = client(api);
  await sdk.monitor({ operation: "get-customer" }, async () => jsonResponse({ id: 1 }));
  sdk.capture({ operation: "get-customer", responseBody: { id: 1 } });
  await sdk.shutdown();
  assert.ok(api.requests[0].events.every((event) => event.responseShape === undefined));
});
