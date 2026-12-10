const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, describe, it } = require("node:test");
const { call, createWorkspace, password } = require("./helpers");

const workspaces = [];

async function newWorkspace() {
  const workspace = await createWorkspace();
  workspaces.push(workspace);
  return workspace;
}

after(async () => {
  for (const { integrationId, token } of workspaces) {
    await call("DELETE", `/integrations/${integrationId}`, { token });
  }
});

describe("tenant isolation", () => {
  let owner;
  let outsider;

  before(async () => {
    owner = await newWorkspace();
    outsider = await newWorkspace();
  });

  it("hides another workspace's integrations", async () => {
    const list = await call("GET", "/integrations", { token: outsider.token });
    assert.ok(!list.body.some((integration) => integration.id === owner.integrationId));

    const direct = await call("GET", `/integrations/${owner.integrationId}`, {
      token: outsider.token,
    });
    assert.equal(direct.status, 404);
  });

  it("refuses events for another workspace's integration", async () => {
    const result = await call("POST", "/events/ingest", {
      token: outsider.apiKey,
      body: {
        events: [
          {
            eventId: randomUUID(),
            integrationId: owner.integrationId,
            operation: "intrude",
            environment: "PRODUCTION",
          },
        ],
      },
    });
    assert.equal(result.status, 400);
  });

  it("rejects requests without a valid token", async () => {
    assert.equal((await call("GET", "/integrations")).status, 401);
    assert.equal((await call("GET", "/integrations", { token: "not-a-token" })).status, 401);
  });
});

describe("sign-in limit", () => {
  const wrong = "wrong-password-123";
  const signIn = (email, attempt, address) =>
    call("POST", "/auth/login", {
      body: { email, password: attempt },
      // The API trusts this header from local callers only.
      headers: { "x-forwarded-for": address },
    });

  async function statuses(count, email, address) {
    const results = [];
    for (let i = 0; i < count; i += 1) {
      results.push((await signIn(email, wrong, address(i))).status);
    }
    return results;
  }

  it("blocks an address after five wrong passwords, but not the user elsewhere", async () => {
    const { email } = await newWorkspace();
    const attacker = () => "203.0.113.1";

    assert.deepEqual(await statuses(4, email, attacker), [401, 401, 401, 401]);
    assert.equal((await signIn(email, password, attacker())).status, 200);

    // The successful sign-in reset the count.
    assert.deepEqual(await statuses(5, email, attacker), [401, 401, 401, 401, 429]);
    assert.equal((await signIn(email, password, attacker())).status, 429);
    assert.equal((await signIn(email, password, "203.0.113.2")).status, 200);
  });

  it("blocks an email after twenty wrong passwords from different addresses", async () => {
    const email = `e2e-${randomUUID()}@example.com`;
    const results = await statuses(21, email, (i) => `198.51.100.${i + 1}`);
    assert.deepEqual(results, [...Array(19).fill(401), 429, 429]);
  });
});
