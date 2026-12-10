import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { IntegrisClient, type IntegrisOptions } from "@integris/sdk-node";
import type { Scenario } from "../scenarios";

export type Target = Pick<IntegrisOptions, "apiKey" | "baseUrl" | "integrationId" | "fetch">;

export type RunResult = { scenario: string; calls: number; undelivered: number };

/**
 * Plays the part of a customer's application: calls the fake provider and reports each call
 * to Integris with the SDK, as a real application would.
 */
export async function runScenario(
  scenario: Scenario,
  providerUrl: string,
  target: Target,
): Promise<RunResult> {
  let undelivered = 0;
  const send = target.fetch ?? fetch;
  const client = new IntegrisClient({
    ...target,
    environment: "DEVELOPMENT",
    captureResponseShape: true,
    fetch: scenario.duplicate ? sendingTwice(send) : send,
    onError: (error, dropped) => {
      undelivered += dropped;
      console.error(`Could not report to Integris: ${error.message}`);
    },
  });
  // A new run must not look like a resend of the last one.
  const run = randomUUID().slice(0, 8);

  const makeCall = async (call: number) => {
    const path = `/provider/${scenario.name}`;
    const url = `${addressFor(scenario, providerUrl)}${path}?call=${call}`;
    const startedAt = performance.now();
    const details = { operation: scenario.name, method: "GET", endpoint: path, traceId: run };
    const request = async () => {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(scenario.timeoutMs ?? 10_000),
      });
      // Wait for the whole answer, leaving it unread for the SDK to inspect.
      await response.clone().text();
      return response;
    };
    if (scenario.ageMs === undefined) {
      // A failed call is the point of the exercise, so its error is not passed on.
      await client.monitor(details, request).catch(() => undefined);
      return;
    }
    const { status } = await request();
    client.capture({
      ...details,
      statusCode: status,
      latencyMs: performance.now() - startedAt,
      timestamp: new Date(Date.now() - scenario.ageMs),
    });
  };
  const calls = Array.from({ length: scenario.calls }, (_, call) => call);
  if (scenario.inOrder) {
    for (const call of calls) {
      await makeCall(call);
      // Keeps the timestamps apart.
      await sleep(5);
    }
  } else {
    await Promise.all(calls.map(makeCall));
  }
  await client.shutdown();
  return {
    scenario: scenario.name,
    calls: scenario.calls,
    undelivered: undelivered + client.pending,
  };
}

function addressFor(scenario: Scenario, providerUrl: string): string {
  // `.invalid` is reserved and never resolves.
  if (scenario.address === "unknown-host") return "http://provider.invalid";
  // Asking a plain HTTP server for HTTPS fails during the TLS handshake.
  if (scenario.address === "bad-tls") return providerUrl.replace(/^http:/, "https:");
  return providerUrl;
}

function sendingTwice(send: typeof fetch): typeof fetch {
  return async (input, init) => {
    await send(input, init);
    return send(input, init);
  };
}
