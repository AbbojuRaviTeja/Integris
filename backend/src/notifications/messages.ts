import { createHmac, timingSafeEqual } from "node:crypto";

export type IncidentSummary = {
  id: string;
  title: string;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  status: string;
  category: string;
  environment: string;
  integrationName: string;
  firstSeenAt: string;
  resolvedAt: string | null;
};

export type NotificationEvent = "incident.opened" | "incident.reopened" | "incident.resolved";

const verbs: Record<NotificationEvent, string> = {
  "incident.opened": "opened",
  "incident.reopened": "reopened",
  "incident.resolved": "resolved",
};

export const severityOrder = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

export function atLeast(severity: string, minimum: string | null | undefined): boolean {
  if (!minimum) return true;
  return severityOrder.indexOf(severity as never) >= severityOrder.indexOf(minimum as never);
}

export function incidentUrl(appUrl: string, incidentId: string): string {
  return `${appUrl.replace(/\/$/, "")}/incidents/${incidentId}`;
}

/** One line a person can read in a chat notification. */
export function headline(event: NotificationEvent, incident: IncidentSummary): string {
  return `Incident ${verbs[event]}: ${incident.title} (${incident.integrationName}, ${incident.environment.toLowerCase()}, ${incident.severity.toLowerCase()})`;
}

export function slackBody(event: NotificationEvent, incident: IncidentSummary, link: string) {
  return { text: `${headline(event, incident)}\n${link}` };
}

export function emailBody(event: NotificationEvent, incident: IncidentSummary, link: string) {
  return {
    subject: `[Integris] ${headline(event, incident)}`,
    text: [
      headline(event, incident),
      "",
      `Integration: ${incident.integrationName}`,
      `Environment: ${incident.environment}`,
      `Severity: ${incident.severity}`,
      `Kind of problem: ${incident.category}`,
      `First seen: ${incident.firstSeenAt}`,
      ...(incident.resolvedAt ? [`Resolved: ${incident.resolvedAt}`] : []),
      "",
      `Open it: ${link}`,
    ].join("\n"),
  };
}

/** The JSON a generic webhook receives. The shape is part of the product: keep it stable. */
export function webhookBody(
  event: NotificationEvent,
  incident: IncidentSummary,
  link: string,
  deliveryId: string,
) {
  return { id: deliveryId, type: event, createdAt: new Date().toISOString(), incident, url: link };
}

/**
 * The signature header for a webhook: `t=<unix seconds>,v1=<hex>`, where the hex is
 * HMAC-SHA256 of `<t>.<body>` with the channel's secret. Receivers should check it and reject
 * old timestamps, so a captured request cannot be replayed later.
 */
export function signWebhook(secret: string, body: string, at = Math.floor(Date.now() / 1000)): string {
  const digest = createHmac("sha256", secret).update(`${at}.${body}`).digest("hex");
  return `t=${at},v1=${digest}`;
}

/** What a receiver does. Included so the documentation's example is tested. */
export function verifyWebhook(
  secret: string,
  body: string,
  header: string,
  toleranceSeconds = 300,
  now = Math.floor(Date.now() / 1000),
): boolean {
  const parts = Object.fromEntries(header.split(",").map((part) => part.split("=") as [string, string]));
  const at = Number(parts.t);
  if (!Number.isInteger(at) || Math.abs(now - at) > toleranceSeconds || !parts.v1) return false;
  const expected = Buffer.from(signWebhook(secret, body, at).split("v1=")[1]!, "hex");
  const given = Buffer.from(parts.v1, "hex");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Slack's incoming webhooks live on one host; refusing others avoids sending to a stranger. */
export function isSlackWebhookUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "hooks.slack.com";
  } catch {
    return false;
  }
}
