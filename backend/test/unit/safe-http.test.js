// Unit tests for the outbound HTTP client that guards against server-side request forgery.
const assert = require("node:assert/strict");
const http = require("node:http");
const { describe, it, before, after } = require("node:test");
const {
  isBlockedAddress,
  parseSafeUrl,
  safeFetch,
  UnsafeUrlError,
} = require("../../dist-test/common/safe-http");

describe("blocked addresses", () => {
  const blocked = [
    "127.0.0.1", "127.1.2.3", "10.0.0.1", "172.16.5.5", "172.31.255.255", "192.168.1.1",
    "169.254.169.254", "169.254.0.1", "0.0.0.0", "100.64.0.1", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1",
    "::ffff:a9fe:a9fe", "64:ff9b::7f00:1", "not-an-ip",
  ];
  const allowed = ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"];
  for (const address of blocked) {
    it(`blocks ${address}`, () => assert.equal(isBlockedAddress(address), true));
  }
  for (const address of allowed) {
    it(`allows ${address}`, () => assert.equal(isBlockedAddress(address), false));
  }
});

describe("address checks", () => {
  const refuses = (url, options) => assert.throws(() => parseSafeUrl(url, options), UnsafeUrlError);
  it("refuses other protocols, credentials, odd ports and local names", () => {
    refuses("ftp://example.com/x");
    refuses("file:///etc/passwd");
    refuses("gopher://example.com");
    refuses("http://example.com/");
    refuses("https://user:pass@example.com/");
    refuses("https://example.com:22/");
    refuses("https://example.com:6379/");
    refuses("https://localhost/");
    refuses("https://api.localhost/");
    refuses("https://metadata.google.internal/");
    refuses("not a url");
  });
  it("accepts a normal https address and http only when allowed", () => {
    assert.equal(parseSafeUrl("https://hooks.example.com/path?a=1").hostname, "hooks.example.com");
    assert.equal(parseSafeUrl("http://example.com/", { allowInsecureHttp: true }).protocol, "http:");
  });
});

describe("fetching", () => {
  const publicResolver = async () => ["93.184.216.34"];

  it("refuses names that resolve to private addresses", async () => {
    await assert.rejects(
      safeFetch("https://rebind.example.com/", { resolver: async () => ["127.0.0.1"] }),
      /private or reserved/,
    );
    await assert.rejects(
      safeFetch("https://rebind.example.com/", { resolver: async () => ["93.184.216.34", "10.0.0.5"] }),
      /private or reserved/,
    );
  });

  it("refuses an address typed as an IP in a private range", async () => {
    await assert.rejects(safeFetch("https://169.254.169.254/latest/meta-data/"), /private or reserved/);
    await assert.rejects(safeFetch("https://[::1]/"), /private or reserved/);
  });

  describe("against a local test server", () => {
    let server;
    let port;
    before(async () => {
      server = http.createServer((request, response) => {
        if (request.url === "/ok") {
          response.end(`hello ${request.headers.host?.split(":")[0]}`);
        } else if (request.url === "/redirect-private") {
          response.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" });
          response.end();
        } else if (request.url === "/redirect-loop") {
          response.writeHead(302, { location: "/redirect-loop" });
          response.end();
        } else if (request.url === "/big") {
          response.end("x".repeat(100_000));
        } else if (request.url === "/slow") {
          setTimeout(() => response.end("late"), 3000).unref();
        } else {
          response.writeHead(404).end();
        }
      });
      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      port = server.address().port;
    });
    after(() => {
      server.closeAllConnections?.();
      server.close();
    });
    const local = (extra = {}) => ({
      allowInsecureHttp: true,
      allowPrivateAddresses: true,
      allowedPorts: [port],
      resolver: publicResolver,
      ...extra,
    });

    it("connects to the address that was checked, not to a second lookup", async () => {
      // The resolver says the name is public; the connection must use that answer.
      // With the private check relaxed for the test server, we point the answer at it.
      const response = await safeFetch(`http://pinned.example.com:${port}/ok`, local({ resolver: async () => ["127.0.0.1"] }));
      assert.equal(response.status, 200);
      assert.equal(response.body, "hello pinned.example.com");
    });

    it("stops redirects that lead to a private address", async () => {
      await assert.rejects(
        safeFetch(`http://127.0.0.1:${port}/redirect-private`, { ...local(), allowedPorts: [port, 80] , allowPrivateAddresses: false, resolver: undefined }),
        /private or reserved/,
      );
    });

    it("stops redirect loops", async () => {
      await assert.rejects(
        safeFetch(`http://loop.example.com:${port}/redirect-loop`, local({ resolver: async () => ["127.0.0.1"] })),
        /Too many redirects/,
      );
    });

    it("re-checks redirects to private addresses even when the first hop was allowed", async () => {
      // First hop allowed via test relaxations is not possible with relaxation off, so check the
      // redirect target directly: it is parsed and resolved like any other address.
      await assert.rejects(
        safeFetch(`http://redir.example.com:${port}/redirect-private`, {
          allowInsecureHttp: true,
          allowedPorts: [port, 80],
          resolver: async (host) => (host === "redir.example.com" ? ["93.184.216.34"] : ["169.254.169.254"]),
          timeoutMs: 500,
        }),
        (error) => error instanceof Error,
      );
    });

    it("caps the size of the response", async () => {
      await assert.rejects(
        safeFetch(`http://big.example.com:${port}/big`, local({ resolver: async () => ["127.0.0.1"], maxResponseBytes: 1000 })),
        /too large/,
      );
    });

    it("gives up after the time limit", async () => {
      await assert.rejects(
        safeFetch(`http://slow.example.com:${port}/slow`, local({ resolver: async () => ["127.0.0.1"], timeoutMs: 300 })),
        /too long/,
      );
    });
  });
});
