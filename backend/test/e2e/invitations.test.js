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
});
