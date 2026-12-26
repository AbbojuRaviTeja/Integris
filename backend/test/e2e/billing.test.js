const assert = require("node:assert/strict");
const { createHmac, randomUUID } = require("node:crypto");
const { after, before, describe, it } = require("node:test");
const { Redis } = require("ioredis");
const { call, createWorkspace, openQueue } = require("./helpers");

const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

/** What Stripe does: sign `<time>.<body>` with the endpoint secret. */
async function sendSigned(payload, { secret = webhookSecret, at = Math.floor(Date.now() / 1000) } = {}) {
  const body = JSON.stringify(payload);
  const signature = createHmac("sha256", secret).update(`${at}.${body}`).digest("hex");
  const base = process.env.API_URL ?? `http://localhost:${process.env.API_PORT ?? 3001}/v1`;
  const response = await fetch(`${base}/billing/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": `t=${at},v1=${signature}` },
    body,
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const subscription = (customer, status, price) => ({
  id: `evt_${randomUUID()}`,
  type: "customer.subscription.updated",
  data: {
    object: {
      id: "sub_test",
      customer,
      status,
      current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400,
      items: { data: [{ price: { id: price } }] },
    },
  },
});

describe("plans, usage and billing", () => {
  let workspace;
  let organizationId;
  let queue;
  let redis;
  const customer = `cus_${randomUUID().slice(0, 8)}`;

  before(async () => {
    assert.ok(webhookSecret, "STRIPE_WEBHOOK_SECRET must be set for the test run (see e2e.sh).");
    workspace = await createWorkspace();
    queue = openQueue();
    redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379");
    organizationId = (await call("GET", "/auth/me", { token: workspace.token })).body.organization.id;
  });

  after(async () => {
    await call("DELETE", `/integrations/${workspace.integrationId}`, { token: workspace.token });
    await queue?.close();
    redis?.disconnect();
  });

  it("starts on the Free plan and shows what it includes", async () => {
    const { status, body } = await call("GET", "/billing", { token: workspace.token });
    assert.equal(status, 200);
    assert.equal(body.plan, "FREE");
    assert.equal(body.usage.integrations.limit, 3);
    assert.equal(body.usage.integrations.used, 1);
    assert.equal(body.billingConfigured, false);
  });

  it("says plainly that checkout is unavailable without a Stripe key", async () => {
    const result = await call("POST", "/billing/checkout", { token: workspace.token, body: { plan: "STARTER" } });
    assert.equal(result.status, 503);
  });

  it("refuses a message with a wrong or missing signature, or an old one", async () => {
    const payload = subscription(customer, "active", "price_test_starter");
    assert.equal((await sendSigned(payload, { secret: "whsec_wrong" })).status, 400);
    assert.equal((await sendSigned(payload, { at: Math.floor(Date.now() / 1000) - 3600 })).status, 400);
    const base = process.env.API_URL ?? "http://localhost:3001/v1";
    const unsigned = await fetch(`${base}/billing/webhook`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    assert.equal(unsigned.status, 400);
  });

  it("changes the plan from signed messages, once each", async () => {
    const link = await sendSigned({
      id: `evt_${randomUUID()}`,
      type: "checkout.session.completed",
      data: { object: { client_reference_id: organizationId, customer, subscription: "sub_test" } },
    });
    assert.equal(link.status, 200, JSON.stringify(link.body));

    const upgrade = subscription(customer, "active", "price_test_starter");
    assert.equal((await sendSigned(upgrade)).body.result, "handled");
    let { body } = await call("GET", "/billing", { token: workspace.token });
    assert.equal(body.plan, "STARTER");
    assert.equal(body.usage.integrations.limit, 10);

    // The same message again changes nothing and says so.
    assert.equal((await sendSigned(upgrade)).body.result, "duplicate");

    // A price we do not know never grants a plan.
    await sendSigned(subscription(customer, "active", "price_unknown"));
    ({ body } = await call("GET", "/billing", { token: workspace.token }));
    assert.equal(body.plan, "FREE");

    await sendSigned(subscription(customer, "active", "price_test_growth"));
    ({ body } = await call("GET", "/billing", { token: workspace.token }));
    assert.equal(body.plan, "GROWTH");

    await sendSigned({ ...subscription(customer, "canceled", "price_test_growth"), type: "customer.subscription.deleted" });
    ({ body } = await call("GET", "/billing", { token: workspace.token }));
    assert.equal(body.plan, "FREE");
  });

  it("stops adding integrations at the plan's limit", async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await redis.del(`plan:${organizationId}`);
    const providers = await call("GET", "/integrations/providers", { token: workspace.token });
    const provider = providers.body[0].name ?? providers.body[0];
    const create = (name) =>
      call("POST", "/integrations", { token: workspace.token, body: { name, provider, environment: "PRODUCTION" } });
    assert.equal((await create("Second")).status, 201);
    assert.equal((await create("Third")).status, 201);
    const fourth = await create("Fourth");
    assert.equal(fourth.status, 403, JSON.stringify(fourth.body));
    assert.match(fourth.body.message, /Free plan includes up to 3 integrations/);
  });

  it("counts stored events and stops accepting them at the monthly limit", async () => {
    const event = () => ({
      eventId: randomUUID(),
      integrationId: workspace.integrationId,
      operation: "meter",
      environment: "PRODUCTION",
    });
    const send = (events) => call("POST", "/events/ingest", { token: workspace.apiKey, body: { events } });
    assert.equal((await send([event(), event(), event()])).status, 202);
    await queue.drain();
    const { body } = await call("GET", "/billing", { token: workspace.token });
    assert.equal(body.usage.events.used, 3);

    // Pretend the month is almost used up.
    const period = new Date().toISOString().slice(0, 7);
    await redis.set(`usage:${organizationId}:${period}`, 9_999);
    const over = await send([event(), event()]);
    assert.equal(over.status, 429, JSON.stringify(over.body));
    assert.match(over.body.message, /limit of 10,000 events/);
    // A batch that fits is still accepted, and nothing was half-counted.
    assert.equal((await send([event()])).status, 202);
  });

  it("keeps another workspace's plan and usage separate", async () => {
    const other = await createWorkspace();
    const { body } = await call("GET", "/billing", { token: other.token });
    assert.equal(body.plan, "FREE");
    assert.equal(body.usage.events.used, 0);
    await call("DELETE", `/integrations/${other.integrationId}`, { token: other.token });
  });
});
