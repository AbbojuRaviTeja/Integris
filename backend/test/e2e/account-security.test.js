const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");
const { describe, it } = require("node:test");
const { call, password } = require("./helpers");

const captureFile = path.resolve(process.env.MAIL_CAPTURE_FILE ?? ".mail-capture.jsonl");

async function register() {
  const email = `sec-${randomUUID()}@example.com`;
  const account = await call("POST", "/auth/register", { body: { name: "Sec Test", email, password } });
  assert.equal(account.status, 201, JSON.stringify(account.body));
  return { email, token: account.body.accessToken, refreshToken: account.body.refreshToken };
}

/** Waits for the link in the latest message to the address (mail is sent in the background). */
async function linkFor(email, subjectPart) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (fs.existsSync(captureFile)) {
      const messages = fs
        .readFileSync(captureFile, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
        .filter((m) => m.to === email && m.subject.includes(subjectPart));
      if (messages.length) {
        return new URL(messages.at(-1).text.match(/https?:\/\/\S+/)[0]);
      }
    }
    await sleep(200);
  }
  throw new Error(`No "${subjectPart}" email arrived for ${email}`);
}

describe("password reset", () => {
  it("resets a password once, and signs out every older session", async () => {
    const user = await register();
    const request = await call("POST", "/auth/forgot-password", { body: { email: user.email } });
    assert.equal(request.status, 202);
    const token = (await linkFor(user.email, "Reset")).searchParams.get("token");

    const newPassword = "another-long-passphrase-2";
    const reset = await call("POST", "/auth/reset-password", { body: { token, password: newPassword } });
    assert.equal(reset.status, 204);

    // The link works only once.
    const again = await call("POST", "/auth/reset-password", { body: { token, password: "third-long-passphrase-3" } });
    assert.equal(again.status, 400);

    // Sessions from before the reset are dead immediately.
    assert.equal((await call("GET", "/auth/me", { token: user.token })).status, 401);
    assert.equal((await call("POST", "/auth/refresh", { body: { refreshToken: user.refreshToken } })).status, 401);

    assert.equal((await call("POST", "/auth/login", { body: { email: user.email, password } })).status, 401);
    const login = await call("POST", "/auth/login", { body: { email: user.email, password: newPassword } });
    assert.equal(login.status, 200, JSON.stringify(login.body));
  });

  it("answers the same way for unknown addresses", async () => {
    const known = await register();
    const a = await call("POST", "/auth/forgot-password", { body: { email: known.email } });
    const b = await call("POST", "/auth/forgot-password", { body: { email: `nobody-${randomUUID()}@example.com` } });
    assert.equal(a.status, b.status);
    assert.deepEqual(a.body, b.body);
  });

  it("rejects an invented token", async () => {
    const result = await call("POST", "/auth/reset-password", {
      body: { token: "x".repeat(43), password: "another-long-passphrase-2" },
    });
    assert.equal(result.status, 400);
  });
});

describe("changing the password and signing out everywhere", () => {
  it("needs the current password and revokes older sessions", async () => {
    const user = await register();
    const wrong = await call("POST", "/auth/change-password", {
      token: user.token,
      body: { currentPassword: "not-the-password-1", newPassword: "another-long-passphrase-2" },
    });
    assert.equal(wrong.status, 401);

    const changed = await call("POST", "/auth/change-password", {
      token: user.token,
      body: { currentPassword: password, newPassword: "another-long-passphrase-2" },
    });
    assert.equal(changed.status, 204);
    assert.equal((await call("GET", "/auth/me", { token: user.token })).status, 401);
  });

  it("signs out other sessions at once", async () => {
    const user = await register();
    const second = await call("POST", "/auth/login", { body: { email: user.email, password } });
    assert.equal(second.status, 200);
    await sleep(1100);
    const third = await call("POST", "/auth/login", { body: { email: user.email, password } });
    assert.equal((await call("POST", "/auth/logout-all", { token: third.body.accessToken })).status, 204);
    assert.equal((await call("GET", "/auth/me", { token: second.body.accessToken })).status, 401);
    assert.equal((await call("GET", "/auth/me", { token: user.token })).status, 401);
  });
});

describe("email verification", () => {
  it("confirms an address from the emailed link, once", async () => {
    const user = await register();
    assert.equal((await call("GET", "/auth/me", { token: user.token })).body.user.emailVerified, false);
    const token = (await linkFor(user.email, "Confirm")).searchParams.get("token");
    assert.equal((await call("POST", "/auth/verify-email", { body: { token } })).status, 204);
    assert.equal((await call("GET", "/auth/me", { token: user.token })).body.user.emailVerified, true);
    assert.equal((await call("POST", "/auth/verify-email", { body: { token } })).status, 400);
  });
});

describe("audit log", () => {
  it("records sensitive actions for admins and stays inside the workspace", async () => {
    const owner = await register();
    const other = await register();
    const key = await call("POST", "/api-keys", {
      token: owner.token,
      body: { name: "Audit key", scopes: ["events:write"] },
    });
    assert.equal(key.status, 201);
    await call("DELETE", `/api-keys/${key.body.id}`, { token: owner.token });

    const log = await call("GET", "/audit-logs", { token: owner.token });
    assert.equal(log.status, 200);
    const actions = log.body.map((entry) => entry.action);
    assert.ok(actions.includes("api_key.created") && actions.includes("api_key.revoked"), actions.join());
    assert.ok(!JSON.stringify(log.body).includes(key.body.key), "raw key must never be logged");

    const theirs = await call("GET", "/audit-logs", { token: other.token });
    assert.ok(!theirs.body.some((entry) => entry.resourceId === key.body.id));
  });
});

describe("HTTP hardening", () => {
  it("sends security headers, echoes a valid request id and allows no cross-origin reads", async () => {
    const base = process.env.API_URL ?? `http://localhost:${process.env.API_PORT ?? 3001}/v1`;
    const response = await fetch(`${base}/health`, {
      headers: { "x-request-id": "test-request-12345", origin: "https://evil.example" },
    });
    assert.equal(response.headers.get("x-request-id"), "test-request-12345");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-powered-by"), null);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.match(response.headers.get("strict-transport-security") ?? "", /max-age=/);

    const bad = await fetch(`${base}/health`, { headers: { "x-request-id": "bad id\twith junk" } });
    assert.notEqual(bad.headers.get("x-request-id"), "bad id\twith junk");
  });
});

describe("organization deletion", () => {
  it("needs the password and the exact name, then removes everything", async () => {
    const user = await register();
    const org = await call("GET", "/organization", { token: user.token });
    const wrongPassword = await call("DELETE", "/organization", {
      token: user.token,
      body: { password: "not-the-password-1", confirmName: org.body.name },
    });
    assert.equal(wrongPassword.status, 403);
    const wrongName = await call("DELETE", "/organization", {
      token: user.token,
      body: { password, confirmName: "something else" },
    });
    assert.equal(wrongName.status, 400);

    const deleted = await call("DELETE", "/organization", {
      token: user.token,
      body: { password, confirmName: org.body.name },
    });
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    assert.equal((await call("POST", "/auth/login", { body: { email: user.email, password } })).status, 401);
  });
});
