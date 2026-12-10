const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, describe, it } = require("node:test");
const { call, createWorkspace, password } = require("./helpers");

// Plays the part of the authenticator app.
const { totpCode } = require(path.resolve(__dirname, "../../dist-test/auth/totp"));
const codeFor = (secret, offset = 0) => totpCode(secret, Math.floor(Date.now() / 30_000) + offset);

describe("two-step verification", () => {
  let workspace;
  let secret;
  let recoveryCodes;

  const signIn = (code) =>
    call("POST", "/auth/login", {
      body: { email: workspace.email, password, ...(code ? { code } : {}) },
    });
  const post = (route, body) =>
    call("POST", `/auth/two-factor/${route}`, { token: workspace.token, body });

  before(async () => {
    workspace = await createWorkspace();
  });

  after(async () => {
    if (workspace) {
      await call("DELETE", `/integrations/${workspace.integrationId}`, { token: workspace.token });
    }
  });

  it("needs the password to start setup", async () => {
    assert.equal((await post("setup", { password: "wrong-password-123" })).status, 400);
    const setup = await post("setup", { password });
    assert.equal(setup.status, 200, JSON.stringify(setup.body));
    secret = setup.body.secret;
    // Not required at sign-in until confirmed.
    assert.equal((await signIn()).status, 200);
  });

  it("turns on once a code confirms the app", async () => {
    const enabled = await post("enable", { code: codeFor(secret) });
    assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
    recoveryCodes = enabled.body.recoveryCodes;
    assert.equal(recoveryCodes.length, 10);
  });

  it("asks for a code after the password", async () => {
    const result = await signIn();
    assert.equal(result.status, 401);
    assert.equal(result.body.twoFactorRequired, true);
    assert.equal((await signIn("000000x")).status, 401);
  });

  it("accepts an app code once", async () => {
    // The current code was used to turn it on, so take the next one.
    const code = codeFor(secret, 1);
    assert.equal((await signIn(code)).status, 200);
    assert.equal((await signIn(code)).status, 401);
  });

  it("accepts a recovery code once", async () => {
    assert.equal((await signIn(recoveryCodes[0])).status, 200);
    assert.equal((await signIn(recoveryCodes[0])).status, 401);
  });

  it("can be turned off with the password and a code", async () => {
    const result = await post("disable", { password, code: recoveryCodes[1] });
    assert.equal(result.status, 204, JSON.stringify(result.body));
    assert.equal((await signIn()).status, 200);
  });
});
