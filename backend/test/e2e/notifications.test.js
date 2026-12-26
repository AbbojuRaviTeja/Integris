const assert = require("node:assert/strict");
const http = require("node:http");
const { createHmac, randomUUID } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");
const { after, before, describe, it } = require("node:test");
const { call, createWorkspace, openQueue } = require("./helpers");

describe("incident notifications", () => {
  let workspace;
  let queue;
  let receiver;
  let receiverUrl;
  const received = [];
  let answerWith = 200;

  before(async () => {
    workspace = await createWorkspace();
    queue = openQueue();
    receiver = http.createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        received.push({ headers: request.headers, body });
        response.writeHead(answerWith).end("ok");
      });
    });
    await new Promise((resolve) => receiver.listen(0, "127.0.0.1", resolve));
    receiverUrl = `http://127.0.0.1:${receiver.address().port}/hook`;
  });

  after(async () => {
    await call("DELETE", `/integrations/${workspace.integrationId}`, { token: workspace.token });
    await queue?.close();
    receiver?.closeAllConnections?.();
    receiver?.close();
  });

  const timeout = (operation = "charge") => ({
    eventId: randomUUID(),
    integrationId: workspace.integrationId,
    operation,
    environment: "PRODUCTION",
    timestamp: new Date().toISOString(),
    errorType: "TIMEOUT",
  });

  async function waitFor(check, what) {
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
      const value = await check();
      if (value) return value;
      await sleep(300);
    }
    throw new Error(`Timed out waiting for ${what}`);
  }

  it("refuses unusable addresses and wrong Slack addresses", async () => {
    // The test setup lets a receiver on this machine through, so blocking of private networks
    // is covered by the unit tests of the outbound client. These checks hold either way.
    for (const target of ["ftp://example.com/x", "not a url", "https://user:pw@example.com/"]) {
      const bad = await call("POST", "/notification-channels", {
        token: workspace.token,
        body: { type: "WEBHOOK", name: "bad", target },
      });
      assert.equal(bad.status, 400, `${target}: ${JSON.stringify(bad.body)}`);
    }
    const slack = await call("POST", "/notification-channels", {
      token: workspace.token,
      body: { type: "SLACK", name: "bad", target: "https://example.com/services/x" },
    });
    assert.equal(slack.status, 400);
  });

  it("sends one signed webhook when an incident opens, and lists it", async () => {
    const created = await call("POST", "/notification-channels", {
      token: workspace.token,
      body: { type: "WEBHOOK", name: "Receiver", target: receiverUrl },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.match(created.body.signingSecret, /^whsec_/);
    assert.equal(created.body.target, undefined, "the address must never be returned");

    await call("POST", "/events/ingest", {
      token: workspace.apiKey,
      body: { events: [timeout(), timeout(), timeout()] },
    });
    await queue.drain();

    const hit = await waitFor(() => received[0], "the webhook");
    const payload = JSON.parse(hit.body);
    assert.equal(payload.type, "incident.opened");
    assert.equal(payload.incident.integrationName, "E2E integration");

    const header = hit.headers["x-integris-signature"];
    const [t, v1] = header.split(",").map((part) => part.split("=")[1]);
    const expected = createHmac("sha256", created.body.signingSecret).update(`${t}.${hit.body}`).digest("hex");
    assert.equal(v1, expected, "the signature must match the secret shown at creation");

    // More failures on the same incident do not send it again.
    await call("POST", "/events/ingest", {
      token: workspace.apiKey,
      body: { events: [timeout(), timeout()] },
    });
    await queue.drain();
    await sleep(5000);
    assert.equal(received.length, 1, "duplicate notifications must be suppressed");

    const deliveries = await waitFor(async () => {
      const list = await call("GET", "/notification-deliveries", { token: workspace.token });
      return list.body.some((d) => d.status === "SENT") ? list.body : null;
    }, "a delivery marked sent");
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0].responseStatus, 200);

    const channels = await call("GET", "/notification-channels", { token: workspace.token });
    assert.ok(!JSON.stringify(channels.body).includes(receiverUrl), "the address must not be listed");
  });

  it("keeps channels inside the workspace", async () => {
    const other = await createWorkspace();
    const list = await call("GET", "/notification-channels", { token: other.token });
    assert.deepEqual(list.body, []);
    const mine = await call("GET", "/notification-channels", { token: workspace.token });
    const touch = await call("DELETE", `/notification-channels/${mine.body[0].id}`, { token: other.token });
    assert.equal(touch.status, 404);
    await call("DELETE", `/integrations/${other.integrationId}`, { token: other.token });
  });

  it("reports a failing receiver when testing a channel", async () => {
    const channels = await call("GET", "/notification-channels", { token: workspace.token });
    answerWith = 500;
    const failed = await call("POST", `/notification-channels/${channels.body[0].id}/test`, {
      token: workspace.token,
    });
    assert.equal(failed.status, 200);
    assert.equal(failed.body.ok, false);
    answerWith = 200;
    const worked = await call("POST", `/notification-channels/${channels.body[0].id}/test`, {
      token: workspace.token,
    });
    assert.equal(worked.body.ok, true);
  });

  it("tries again after a failure and then marks it sent", async () => {
    received.length = 0;
    answerWith = 503;
    await call("POST", "/events/ingest", {
      token: workspace.apiKey,
      body: { events: [timeout("refund"), timeout("refund"), timeout("refund")] },
    });
    await queue.drain();
    await waitFor(() => received.length >= 1, "the first, failing attempt");
    answerWith = 200;
    const delivery = await waitFor(async () => {
      const list = await call("GET", "/notification-deliveries", { token: workspace.token });
      return list.body.find((d) => d.status === "SENT" && d.attempts >= 2);
    }, "a retry that succeeded");
    assert.ok(delivery.attempts >= 2);
  });
});
