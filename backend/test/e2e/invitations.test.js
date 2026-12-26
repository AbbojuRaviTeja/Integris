const assert = require("node:assert/strict");
const { after, describe, it } = require("node:test");
const { call, createWorkspace } = require("./helpers");

const workspaces = [];

after(async () => {
  for (const { integrationId, token } of workspaces) {
    await call("DELETE", `/integrations/${integrationId}`, { token });
  }
});

describe("invitations", () => {
  it("lets the invited person join the workspace", async () => {
    const owner = await createWorkspace();
    const invitee = await createWorkspace();
    workspaces.push(owner, invitee);

    const invitation = await call("POST", "/organization/invitations", {
      token: owner.token,
      body: { email: invitee.email, role: "VIEWER" },
    });
    assert.equal(invitation.status, 201, JSON.stringify(invitation.body));
    // True only when SMTP_URL is configured.
    assert.equal(typeof invitation.body.emailSent, "boolean");

    const accepted = await call("POST", "/organization/invitations/accept", {
      token: invitee.token,
      body: { token: invitation.body.token },
    });
    assert.ok(accepted.status < 300, JSON.stringify(accepted.body));

    const members = await call("GET", "/organization/members", { token: owner.token });
    assert.ok(members.body.some((member) => member.email === invitee.email));
  });

  it("hands the workspace to another member, who then becomes the only owner", async () => {
    const owner = await createWorkspace();
    const invitee = await createWorkspace();
    workspaces.push(owner, invitee);
    const invitation = await call("POST", "/organization/invitations", {
      token: owner.token,
      body: { email: invitee.email, role: "ADMIN" },
    });
    const accepted = await call("POST", "/organization/invitations/accept", {
      token: invitee.token,
      body: { token: invitation.body.token },
    });
    const members = await call("GET", "/organization/members", { token: owner.token });
    const target = members.body.find((member) => member.email === invitee.email);
    assert.ok(target, "the invited person must be a member");

    const wrongPassword = await call("POST", "/organization/transfer-ownership", {
      token: owner.token,
      body: { userId: target.userId ?? target.id, password: "not-the-password-1" },
    });
    assert.equal(wrongPassword.status, 403);

    const transferred = await call("POST", "/organization/transfer-ownership", {
      token: owner.token,
      body: { userId: target.userId ?? target.id, password: owner.password },
    });
    assert.equal(transferred.status, 204, JSON.stringify(transferred.body));

    const after = await call("GET", "/organization/members", { token: owner.token });
    assert.equal(after.body.filter((member) => member.role === "OWNER").length, 1);
    assert.equal(after.body.find((member) => member.email === owner.email).role, "ADMIN");
    // The former owner can no longer delete the workspace.
    const refused = await call("DELETE", "/organization", {
      token: owner.token,
      body: { password: owner.password, confirmName: "x" },
    });
    assert.equal(refused.status, 403);
    assert.ok(accepted.status < 300);
  });
});
