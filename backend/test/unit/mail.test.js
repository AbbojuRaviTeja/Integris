// Unit tests for invitation email, using a minimal in-process SMTP server.
const assert = require("node:assert/strict");
const net = require("node:net");
const { after, before, describe, it } = require("node:test");
require("reflect-metadata");
const { MailService } = require("../../dist-test/mail/mail.service");

const received = [];
const server = net.createServer((socket) => {
  let inData = false;
  let message = "";
  let buffer = "";
  socket.write("220 test\r\n");
  socket.on("data", (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\r\n")) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (inData) {
        if (line === ".") {
          inData = false;
          received.push(message);
          socket.write("250 queued\r\n");
        } else {
          message += `${line}\n`;
        }
      } else if (line.startsWith("DATA")) {
        inData = true;
        socket.write("354 go ahead\r\n");
      } else if (line.startsWith("QUIT")) {
        socket.end("221 bye\r\n");
      } else {
        socket.write("250 ok\r\n");
      }
    }
  });
});

const service = (settings) => new MailService({ get: (name) => settings[name] });
const invitation = {
  to: "teammate@example.com",
  organizationName: "Acme",
  role: "DEVELOPER",
  token: "invite_abc123",
  expiresAt: new Date("2030-01-01T00:00:00Z"),
};

describe("invitation email", () => {
  let smtpUrl;

  before(async () => {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    smtpUrl = `smtp://127.0.0.1:${server.address().port}?ignoreTLS=true`;
  });

  after(() => server.close());

  it("sends the invitation link to the invitee", async () => {
    const mail = service({ SMTP_URL: smtpUrl, APP_URL: "https://app.example.com/" });

    assert.equal(await mail.sendInvitation(invitation), true);

    // Undo the quoted-printable encoding used for long lines.
    const message = received[0].replace(/=\n/g, "").replace(/=3D/g, "=");
    assert.match(message, /To: teammate@example\.com/);
    assert.match(message, /https:\/\/app\.example\.com\/accept-invitation\?token=invite_abc123/);
  });

  it("reports that nothing was sent when no mail server is configured", async () => {
    assert.equal(await service({}).sendInvitation(invitation), false);
  });

  it("does not fail when the mail server is unreachable", async () => {
    const mail = service({ SMTP_URL: "smtp://127.0.0.1:1" });
    assert.equal(await mail.sendInvitation(invitation), false);
  });
});
