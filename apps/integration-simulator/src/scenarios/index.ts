import { changedCustomers, customer } from "../fixtures/customers";

/** How the fake provider answers one request. */
export type Reply = {
  status: number;
  body?: unknown;
  delayMs?: number;
  /** Cut the connection instead of answering. */
  reset?: boolean;
};

export type Scenario = {
  name: string;
  summary: string;
  /** What Integris should do with it today. */
  expected: string;
  /** Calls made in one run. Enough to reach the incident threshold. */
  calls: number;
  /** The provider's answer to the call with this number, starting at 0. */
  reply: (call: number) => Reply;
  /** How long the caller waits before giving up. */
  timeoutMs?: number;
  /** Break the way the caller reaches the provider, rather than the answer. */
  address?: "unknown-host" | "bad-tls";
  /** Report calls as having happened this long ago. */
  ageMs?: number;
  /** Report every event twice. */
  duplicate?: boolean;
  /** Make the calls one after another, because their order matters. */
  inOrder?: boolean;
};

const ok: Reply = { status: 200, body: customer };
const failing = (status: number) => (): Reply => ({ status, body: { error: "simulated" } });

function status(code: number, summary: string, category: string, calls = 5): Scenario {
  return {
    name: `http-${code}`,
    summary,
    expected: `Opens a "${category}" incident.`,
    calls,
    reply: failing(code),
  };
}

/** Answers normally often enough to be learned, then changes the response. */
function shape(name: string, summary: string, body: unknown): Scenario {
  return {
    name,
    summary,
    expected: 'Opens a "response schema changed" incident.',
    calls: 10,
    inOrder: true,
    reply: (call) => (call < 5 ? ok : { status: 200, body }),
  };
}

export const scenarios: Scenario[] = [
  {
    name: "healthy",
    summary: "Every call works.",
    expected: "No incident.",
    calls: 5,
    reply: () => ok,
  },

  status(401, "The credentials are rejected.", "authentication"),
  status(403, "The account is not allowed to do this.", "permission"),
  status(429, "Too many requests.", "rate limit"),
  status(500, "The provider has an internal error.", "provider server error"),
  status(502, "Bad gateway.", "provider server error"),
  status(503, "The provider is unavailable.", "provider server error"),
  status(504, "The provider's gateway timed out.", "provider server error"),

  {
    name: "timeout",
    summary: "The provider is too slow and the caller gives up.",
    expected: 'Opens a "timeout" incident.',
    calls: 3,
    timeoutMs: 300,
    reply: () => ({ ...ok, delayMs: 2000 }),
  },
  {
    name: "dns-failure",
    summary: "The provider's address cannot be found.",
    expected: 'Opens a "dns" incident.',
    calls: 3,
    address: "unknown-host",
    reply: () => ok,
  },
  {
    name: "connection-reset",
    summary: "The connection is cut before an answer arrives.",
    expected: 'Opens a "connection" incident.',
    calls: 3,
    reply: () => ({ status: 0, reset: true }),
  },
  {
    name: "tls-failure",
    summary: "A secure connection cannot be set up.",
    expected: 'Opens a "tls" incident.',
    calls: 3,
    address: "bad-tls",
    reply: () => ok,
  },

  {
    name: "high-latency",
    summary: "Calls work but take over three seconds.",
    expected: 'Opens a "high latency" incident.',
    calls: 5,
    reply: () => ({ ...ok, delayMs: 3100 }),
  },
  {
    name: "error-spike",
    summary: "7 of 20 calls fail (35%).",
    expected: 'Opens a "provider server error" incident.',
    calls: 20,
    reply: (call) => (call % 3 === 0 ? { status: 500 } : ok),
  },

  shape("missing-field", "`email` disappears from the response.", changedCustomers.missingField),
  shape("renamed-field", "`name` becomes `full_name`.", changedCustomers.renamedField),
  shape("type-change", "`id` changes from a number to text.", changedCustomers.changedType),
  shape(
    "nested-change",
    "`address` changes from an object to text.",
    changedCustomers.changedNesting,
  ),
  shape("array-change", "`tags` changes from texts to objects.", changedCustomers.changedArray),

  {
    name: "duplicate-events",
    summary: "Every event is reported twice.",
    expected: "Stores each event once.",
    calls: 3,
    duplicate: true,
    reply: failing(500),
  },
  {
    name: "delayed-events",
    summary: "Failures are reported 20 minutes after they happened.",
    expected: "Opens an incident dated when the failures happened.",
    calls: 3,
    ageMs: 20 * 60_000,
    reply: failing(500),
  },
];

export function findScenario(name: string): Scenario | undefined {
  return scenarios.find((scenario) => scenario.name === name);
}
