const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sanitizeSegment(segment: string): string {
  if (segment.includes("@") || segment.toLowerCase().includes("%40")) return ":redacted";
  if (uuidPattern.test(segment) || /^\d{4,}$/.test(segment)) return ":id";
  // Long segments that mix letters and digits are usually tokens or record IDs.
  if (segment.length >= 16 && /\d/.test(segment) && /[a-z]/i.test(segment)) return ":redacted";
  return segment;
}

/**
 * Reduces a URL or path to a path that is safe to send: no host, credentials, query string or
 * fragment, and no segments that look like IDs, email addresses or tokens.
 */
export function sanitizeEndpoint(value: string): string {
  let path = value.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname;
    } catch {
      return "/:unparseable";
    }
  }
  path = path.split(/[?#]/, 1)[0] ?? "";
  return path.split("/").map(sanitizeSegment).join("/").slice(0, 512);
}

/** Maps a thrown error to a short code. The error message is never sent. */
export function classifyError(error: unknown): string {
  const details: string[] = [];
  let current: unknown = error;
  // fetch() wraps the network failure in `cause`.
  for (let depth = 0; depth < 3 && typeof current === "object" && current !== null; depth += 1) {
    const { name, code, cause } = current as { name?: unknown; code?: unknown; cause?: unknown };
    details.push(String(name ?? ""), String(code ?? ""));
    current = cause;
  }
  const text = details.join(" ").toUpperCase();
  if (/TIMEOUT|TIMEDOUT|ABORT/.test(text)) return "TIMEOUT";
  if (/ENOTFOUND|EAI_AGAIN/.test(text)) return "DNS_ERROR";
  if (/CERT|TLS|SSL/.test(text)) return "TLS_ERROR";
  if (/ECONN|EPIPE|EHOSTUNREACH|ENETUNREACH|SOCKET/.test(text)) return "CONNECTION_ERROR";
  return "UNKNOWN_ERROR";
}
