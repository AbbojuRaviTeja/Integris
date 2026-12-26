import { BlockList, isIP } from "node:net";
import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";

/**
 * Outbound HTTP for addresses that users give us (webhooks, issue trackers).
 *
 * Without care, a user could point such an address at our own network (the database, the cloud
 * metadata service, an admin page) and make the server fetch it for them. This is called SSRF.
 * The rules here:
 *  - only http(s), no username or password in the address, only the ports listed below;
 *  - the name is resolved once, every resulting address is checked, and the connection is made
 *    to that checked address. A second lookup (the "DNS rebinding" trick) is never made;
 *  - redirects are followed by hand and each hop is checked again;
 *  - a deadline for the whole request and a cap on the size of the answer.
 */

const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, includes the cloud metadata address 169.254.169.254
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, includes broadcast
] as const) {
  blocked.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["64:ff9b::", 96], // NAT64: would reach IPv4 addresses
  ["100::", 64], // discard
  ["2001:db8::", 32], // documentation
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as const) {
  blocked.addSubnet(network, prefix, "ipv6");
}

/** True when the address is not a normal public internet address. */
export function isBlockedAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 0) return true;
  if (version === 6) {
    // An IPv4 address wearing an IPv6 coat (::ffff:10.0.0.1 or ::ffff:0a00:0001).
    const mapped = address.toLowerCase().match(/^(?:0*:)*:?ffff:(.+)$/);
    if (mapped?.[1]) {
      const rest = mapped[1];
      if (isIP(rest) === 4) return isBlockedAddress(rest);
      const parts = rest.split(":");
      if (parts.length === 2) {
        const high = Number.parseInt(parts[0]!, 16);
        const low = Number.parseInt(parts[1]!, 16);
        if (Number.isInteger(high) && Number.isInteger(low)) {
          return isBlockedAddress(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
        }
      }
      return true;
    }
    return blocked.check(address, "ipv6");
  }
  return blocked.check(address, "ipv4");
}

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

export type Resolver = (hostname: string) => Promise<string[]>;

const defaultResolver: Resolver = async (hostname) =>
  (await dnsLookup(hostname, { all: true, verbatim: true })).map((entry) => entry.address);

export type SafeHttpOptions = {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  /** Whole-request deadline in milliseconds. */
  timeoutMs?: number;
  maxResponseBytes?: number;
  maxRedirects?: number;
  /** "any" is for tests only. */
  allowedPorts?: number[] | "any";
  /** http:// is refused unless this is on. */
  allowInsecureHttp?: boolean;
  /** Replaces the DNS lookup (for tests). */
  resolver?: Resolver;
  /** Lets tests reach a server on this machine. Never set it in application code. */
  allowPrivateAddresses?: boolean;
};

export type SafeHttpResponse = { status: number; headers: http.IncomingHttpHeaders; body: string };

const defaults = {
  timeoutMs: 10_000,
  maxResponseBytes: 256 * 1024,
  maxRedirects: 3,
  allowedPorts: [80, 443, 8080, 8443],
};

/** Checks the address text and returns the parsed address. Throws UnsafeUrlError. */
export function parseSafeUrl(
  input: string,
  options: Pick<SafeHttpOptions, "allowedPorts" | "allowInsecureHttp" | "allowPrivateAddresses"> = {},
): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new UnsafeUrlError("The address is not a valid URL.");
  }
  if (url.protocol !== "https:" && !(options.allowInsecureHttp && url.protocol === "http:")) {
    throw new UnsafeUrlError("Only https:// addresses are allowed.");
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError("Addresses with a username or password are not allowed.");
  }
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  const ports = options.allowedPorts ?? defaults.allowedPorts;
  if (ports !== "any" && !ports.includes(port)) {
    throw new UnsafeUrlError(`Port ${port} is not allowed.`);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const localNames = !options.allowPrivateAddresses;
  if (!host || (localNames && (host === "localhost" || host.endsWith(".localhost"))) || host.endsWith(".internal")) {
    throw new UnsafeUrlError("This host name is not allowed.");
  }
  return url;
}

/** Resolves the host and returns one address that is safe to connect to. */
async function pickAddress(url: URL, options: SafeHttpOptions): Promise<{ address: string; family: 4 | 6 }> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : await (options.resolver ?? defaultResolver)(host);
  if (addresses.length === 0) throw new UnsafeUrlError("The host name did not resolve.");
  // Every answer must be public: one private address among several is enough to refuse.
  if (!options.allowPrivateAddresses && addresses.some(isBlockedAddress)) {
    throw new UnsafeUrlError("The address points to a private or reserved network.");
  }
  const address = addresses[0]!;
  return { address, family: isIP(address) === 6 ? 6 : 4 };
}

function once(
  url: URL,
  target: { address: string; family: 4 | 6 },
  options: SafeHttpOptions,
  deadline: number,
): Promise<SafeHttpResponse> {
  const maxBytes = options.maxResponseBytes ?? defaults.maxResponseBytes;
  const transport = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      reject(new UnsafeUrlError("The request took too long."));
      return;
    }
    const request = transport.request(
      url,
      {
        method: options.method ?? "GET",
        headers: {
          "user-agent": "Integris/1.0",
          ...(options.body ? { "content-length": String(Buffer.byteLength(options.body)) } : {}),
          ...options.headers,
        },
        // The connection goes to the address already checked; the host name is only used for
        // the certificate and the Host header.
        lookup: (_host, lookupOptions, callback) => {
          // Newer Node versions ask for a list of answers, older ones for a single answer.
          if (lookupOptions.all) {
            (callback as (e: null, a: { address: string; family: number }[]) => void)(null, [target]);
          } else {
            (callback as (e: null, a: string, f: number) => void)(null, target.address, target.family);
          }
        },
        agent: false,
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            request.destroy(new UnsafeUrlError("The response is too large."));
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
        response.on("error", reject);
      },
    );
    request.setTimeout(remaining, () => request.destroy(new UnsafeUrlError("The request took too long.")));
    request.on("error", reject);
    request.end(options.body);
  });
}

/** Fetches an address given by a user, with the protections described at the top of the file. */
export async function safeFetch(input: string, options: SafeHttpOptions = {}): Promise<SafeHttpResponse> {
  const deadline = Date.now() + (options.timeoutMs ?? defaults.timeoutMs);
  const maxRedirects = options.maxRedirects ?? defaults.maxRedirects;
  let url = parseSafeUrl(input, options);
  for (let hop = 0; ; hop += 1) {
    const target = await pickAddress(url, options);
    const response = await once(url, target, options, deadline);
    const location = response.headers.location;
    if (response.status >= 300 && response.status < 400 && location) {
      if (hop >= maxRedirects) throw new UnsafeUrlError("Too many redirects.");
      // Each hop is checked from scratch, so a redirect cannot lead inside the network.
      url = parseSafeUrl(new URL(location, url).toString(), options);
      continue;
    }
    return response;
  }
}

/**
 * For checking an address when someone saves it, so they hear about a bad one straight away.
 * The same checks run again at every request, because DNS answers can change later.
 */
export async function assertSafeDestination(
  input: string,
  options: SafeHttpOptions = {},
): Promise<URL> {
  const url = parseSafeUrl(input, options);
  await pickAddress(url, options);
  return url;
}

/**
 * The settings for outbound requests to customer-given addresses. The one switch exists so
 * automated tests can reach a receiver on this machine; the API refuses to start with it on in
 * production.
 */
export function outboundPolicy(env: { NODE_ENV?: string | undefined; ALLOW_PRIVATE_OUTBOUND?: string | undefined }) {
  const testMode = env.ALLOW_PRIVATE_OUTBOUND === "true";
  if (testMode && env.NODE_ENV === "production") {
    throw new Error("ALLOW_PRIVATE_OUTBOUND must not be set in production.");
  }
  return {
    allowInsecureHttp: env.NODE_ENV !== "production",
    ...(testMode ? { allowPrivateAddresses: true, allowedPorts: "any" as const } : {}),
  };
}
