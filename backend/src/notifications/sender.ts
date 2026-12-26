import { ConfigService } from "@nestjs/config";
import { decryptSecret } from "../auth/totp";
import { outboundPolicy, safeFetch, UnsafeUrlError } from "../common/safe-http";
import type { MailService } from "../mail/mail.service";
import { channelSecretPurpose } from "./constants";
import {
  emailBody,
  incidentUrl,
  signWebhook,
  slackBody,
  webhookBody,
  type IncidentSummary,
  type NotificationEvent,
} from "./messages";

export type ChannelRecord = {
  type: "SLACK" | "EMAIL" | "WEBHOOK";
  target: string;
  signingSecret: string | null;
};

export class PermanentSendError extends Error {}

/** Sends one notification. Throws to ask for a retry, or PermanentSendError to give up. */
export async function sendNotification(
  deps: { config: ConfigService; mail: MailService },
  channel: ChannelRecord,
  event: NotificationEvent,
  incident: IncidentSummary,
  deliveryId: string,
): Promise<{ responseStatus?: number }> {
  const key = deps.config.get<string>("TWO_FACTOR_KEY") || deps.config.getOrThrow<string>("JWT_ACCESS_SECRET");
  const target = decryptSecret(channel.target, key, channelSecretPurpose);
  const link = incidentUrl(deps.config.get<string>("APP_URL") || "http://localhost:3000", incident.id);

  if (channel.type === "EMAIL") {
    const message = emailBody(event, incident, link);
    if (!(await deps.mail.sendNotification({ to: target, ...message }))) {
      throw new Error("The mail server did not accept the message.");
    }
    return {};
  }

  const body = JSON.stringify(
    channel.type === "SLACK" ? slackBody(event, incident, link) : webhookBody(event, incident, link, deliveryId),
  );
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (channel.type === "WEBHOOK") {
    const secret = channel.signingSecret ? decryptSecret(channel.signingSecret, key, channelSecretPurpose) : "";
    headers["x-integris-signature"] = signWebhook(secret, body);
    headers["x-integris-event"] = event;
    headers["x-integris-delivery"] = deliveryId;
  }
  try {
    const response = await safeFetch(target, {
      method: "POST",
      headers,
      body,
      timeoutMs: 10_000,
      maxResponseBytes: 16 * 1024,
      // A webhook that redirects is almost always a mistake; following it would send our signed
      // body to somewhere the customer did not name.
      maxRedirects: 0,
      ...outboundPolicy({
        NODE_ENV: deps.config.get<string>("NODE_ENV"),
        ALLOW_PRIVATE_OUTBOUND: deps.config.get<string>("ALLOW_PRIVATE_OUTBOUND"),
      }),
    });
    if (response.status >= 200 && response.status < 300) return { responseStatus: response.status };
    const message = `The receiver answered ${response.status}.`;
    // Their mistake (wrong address, bad credentials): trying again will not help. 408 and 429 will.
    if (response.status >= 300 && response.status < 500 && response.status !== 408 && response.status !== 429) {
      throw Object.assign(new PermanentSendError(message), { responseStatus: response.status });
    }
    throw Object.assign(new Error(message), { responseStatus: response.status });
  } catch (error) {
    // An address that points into our own network will never become acceptable.
    if (error instanceof UnsafeUrlError && !/took too long|too large/.test(error.message)) {
      throw new PermanentSendError(error.message);
    }
    throw error;
  }
}
