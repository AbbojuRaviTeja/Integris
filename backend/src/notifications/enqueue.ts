import type { Prisma } from "../generated/prisma/client";
import { atLeast, type NotificationEvent } from "./messages";

const windowMs = 10 * 60 * 1000;

const events: Record<string, NotificationEvent | undefined> = {
  opened: "incident.opened",
  reopened: "incident.reopened",
  resolved: "incident.resolved",
};

/**
 * Records, in the same transaction as the incident change, one waiting notification for every
 * channel that wants to hear about it. Because it is in the same transaction, a notification
 * exists exactly when the change was saved. The worker sends them afterwards.
 *
 * Duplicate suppression: the same channel, incident and kind of change inside one ten-minute
 * window gives the same key, and the database refuses the second one. An incident that flaps
 * open, resolved, open produces at most one message per kind per window.
 */
export async function queueNotifications(
  transaction: Prisma.TransactionClient,
  incidentId: string,
  change: string,
): Promise<void> {
  const event = events[change];
  if (!event) return;
  const channels = await transaction.notificationChannel.findMany({
    where: { enabled: true },
    select: { id: true, events: true, minSeverity: true },
  });
  if (channels.length === 0) return;
  const incident = await transaction.incident.findUniqueOrThrow({
    where: { id: incidentId },
    select: { organizationId: true, severity: true },
  });
  const window = Math.floor(Date.now() / windowMs);
  const wanted = channels.filter(
    (channel) =>
      // Someone who asked for "opened" also hears about a reopened incident.
      (channel.events.includes(event) ||
        (event === "incident.reopened" && channel.events.includes("incident.opened"))) &&
      atLeast(incident.severity, channel.minSeverity),
  );
  if (wanted.length === 0) return;
  await transaction.notificationDelivery.createMany({
    data: wanted.map((channel) => ({
      organizationId: incident.organizationId,
      channelId: channel.id,
      incidentId,
      event,
      dedupeKey: `${incidentId}:${event}:${window}`,
    })),
    skipDuplicates: true,
  });
}
