import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Checks the Stripe-Signature header: `t=<seconds>,v1=<hex>[,v1=<hex>]`, where each hex is
 * HMAC-SHA256 of `<t>.<raw body>` with the endpoint's secret. The raw bytes matter: parsing and
 * re-writing the JSON would change them. Old timestamps are refused so a captured message cannot
 * be replayed later.
 */
export function verifyStripeSignature(
  rawBody: Buffer,
  header: string | undefined,
  secret: string,
  toleranceSeconds = 300,
  now = Math.floor(Date.now() / 1000),
): boolean {
  if (!header || !secret) return false;
  let timestamp = Number.NaN;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [key, value] = part.split("=");
    if (key === "t") timestamp = Number(value);
    if (key === "v1" && value) signatures.push(value);
  }
  if (!Number.isInteger(timestamp) || Math.abs(now - timestamp) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest();
  return signatures.some((signature) => {
    const given = Buffer.from(signature, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

const apiBase = "https://api.stripe.com/v1";

/** A small form-encoded call to Stripe. The key is read from configuration and never logged. */
export async function stripeCall(
  secretKey: string,
  path: string,
  form: Record<string, string>,
  idempotencyKey?: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(`${apiBase}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${secretKey}`,
      "content-type": "application/x-www-form-urlencoded",
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
    },
    body: new URLSearchParams(form),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message = (body.error as { message?: string } | undefined)?.message ?? `status ${response.status}`;
    throw new Error(`Stripe: ${message}`);
  }
  return body;
}
