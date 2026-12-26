const assert = require("node:assert/strict");
const http = require("node:http");
const { randomUUID } = require("node:crypto");
const { after, before, describe, it } = require("node:test");
const { call, createWorkspace, openQueue } = require("./helpers");

// The API is started with GITHUB_API_URL pointing here (see e2e.sh and the CI file).
const githubPort = Number(new URL(process.env.GITHUB_API_URL ?? "http://127.0.0.1:39001").port);

describe("GitHub and Jira issues", () => {
  let workspace;
  let queue;
  let server;
  let serverUrl;
  const requests = [];
  let incidentId;

  before(async () => {
    workspace = await createWorkspace();
    queue = openQueue();
    server = http.createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        requests.push({ url: request.url, headers: request.headers, body: body && JSON.parse(body) });
        response.setHeader("content-type", "application/json");
        if (request.url.startsWith("/repos/acme/app/issues")) {
          response.writeHead(201).end(JSON.stringify({ number: 42, html_url: "https://github.com/acme/app/issues/42" }));
        } else if (request.url === "/rest/api/3/issue") {
          response.writeHead(201).end(JSON.stringify({ key: "OPS-7" }));
        } else {
          response.writeHead(404).end("{}");
        }
      });
    });
    await new Promise((resolve) => server.listen(githubPort, "127.0.0.1", resolve));
    serverUrl = `http://127.0.0.1:${githubPort}`;

    const event = () => ({
      eventId: randomUUID(),
      integrationId: workspace.integrationId,
      operation: "charge",
      environment: "PRODUCTION",
      errorType: "TIMEOUT",
    });
    await call("POST", "/events/ingest", { token: workspace.apiKey, body: { events: [event(), event(), event()] } });
    await queue.drain();
    const incidents = await call("GET", "/incidents", { token: workspace.token });
    incidentId = incidents.body[0].id;
  });

  after(async () => {
    await call("DELETE", `/integrations/${workspace.integrationId}`, { token: workspace.token });
    await queue?.close();
    server?.closeAllConnections?.();
    server?.close();
  });

  it("needs a connection first, and never returns the token", async () => {
    const early = await call("POST", `/incidents/${incidentId}/issues`, { token: workspace.token, body: { provider: "GITHUB" } });
    assert.equal(early.status, 400);

    const connect = await call("PUT", "/issue-trackers/github", {
      token: workspace.token,
      body: { project: "acme/app", token: "ghp_supersecrettoken123" },
    });
    assert.equal(connect.status, 204, JSON.stringify(connect.body));
    const list = await call("GET", "/issue-trackers", { token: workspace.token });
    assert.equal(list.body[0].project, "acme/app");
    assert.ok(!JSON.stringify(list.body).includes("ghp_supersecrettoken123"));
  });

  it("creates one GitHub issue and returns the same one when asked again", async () => {
    const first = await call("POST", `/incidents/${incidentId}/issues`, { token: workspace.token, body: { provider: "GITHUB" } });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.created, true);
    assert.equal(first.body.externalId, "#42");
    const sent = requests.find((r) => r.url.startsWith("/repos/acme/app/issues"));
    assert.equal(sent.headers.authorization, "Bearer ghp_supersecrettoken123");
    assert.match(sent.body.body, /Incident in Integris/);

    const again = await call("POST", `/incidents/${incidentId}/issues`, { token: workspace.token, body: { provider: "GITHUB" } });
    assert.equal(again.body.created, false);
    assert.equal(again.body.url, first.body.url);
    assert.equal(requests.filter((r) => r.url.startsWith("/repos/")).length, 1, "no duplicate issue");
  });

  it("makes only one issue when two requests arrive together", async () => {
    await call("PUT", "/issue-trackers/jira", {
      token: workspace.token,
      body: { project: "OPS", token: "jira-api-token-123", baseUrl: serverUrl, accountEmail: "bot@example.com" },
    });
    const results = await Promise.all([
      call("POST", `/incidents/${incidentId}/issues`, { token: workspace.token, body: { provider: "JIRA" } }),
      call("POST", `/incidents/${incidentId}/issues`, { token: workspace.token, body: { provider: "JIRA" } }),
    ]);
    const created = results.filter((r) => r.status === 200 && r.body.created);
    assert.equal(created.length, 1, JSON.stringify(results.map((r) => r.status)));
    assert.equal(requests.filter((r) => r.url === "/rest/api/3/issue").length, 1);
    const jira = requests.find((r) => r.url === "/rest/api/3/issue");
    assert.match(jira.headers.authorization, /^Basic /);
  });

  it("does not let another workspace use this connection", async () => {
    const other = await createWorkspace();
    const result = await call("POST", `/incidents/${incidentId}/issues`, { token: other.token, body: { provider: "GITHUB" } });
    assert.equal(result.status, 404);
    await call("DELETE", `/integrations/${other.integrationId}`, { token: other.token });
  });
});
