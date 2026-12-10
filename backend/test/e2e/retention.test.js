// Deleting old events. Needs the database, Redis, the API and the worker.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, describe, it } = require("node:test");
const { call, createWorkspace, openQueue } = require("./helpers");
const { PrismaService } = require("../../dist-test/database/prisma.service");
const { RetentionService } = require("../../dist-test/worker/retention.service");

// Ten years, so that nothing but this test's own events is old enough to be deleted.
const days = 3650;

describe("event retention", () => {
  let workspace;
  let queue;
  let prisma;

  before(async () => {
    workspace = await createWorkspace();
    queue = openQueue();
    prisma = new PrismaService({
      get: (_name, otherwise) => otherwise,
      getOrThrow: () => process.env.DATABASE_URL,
    });
  });

  after(async () => {
    if (workspace) {
      await call("DELETE", `/integrations/${workspace.integrationId}`, { token: workspace.token });
    }
    await queue?.close();
    await prisma?.$disconnect();
  });

  const event = (operation, ageDays, fields) => ({
    eventId: randomUUID(),
    integrationId: workspace.integrationId,
    operation,
    environment: "PRODUCTION",
    timestamp: new Date(Date.now() - ageDays * 24 * 60 * 60 * 1000).toISOString(),
    ...fields,
  });
  const service = (setting) => new RetentionService(prisma, { get: () => setting });
  const requests = async () => {
    const response = await call("GET", "/incidents", { token: workspace.token });
    return response.body;
  };

  it("deletes old events but keeps recent ones and incident evidence", async () => {
    const old = days + 30;
    const events = [
      event("quiet", old, { statusCode: 200 }),
      event("quiet", old, { statusCode: 200 }),
      event("recent", 0, { statusCode: 200 }),
      // Three timeouts open an incident, so these are kept however old.
      ...[1, 2, 3].map(() => event("broken", old, { errorType: "TIMEOUT" })),
    ];
    const sent = await call("POST", "/events/ingest", {
      token: workspace.apiKey,
      body: { events },
    });
    assert.equal(sent.status, 202, JSON.stringify(sent.body));
    await queue.drain();

    assert.equal(await service(0).run(), 0, "off by default");
    assert.equal(await service(days).run(), 2);
    assert.equal(await service(days).run(), 0);
    const [incident] = await requests();
    assert.equal(incident._count.events, 3);
  });
});
