import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomBytes } from "node:crypto";
import { UsageService } from "../billing/usage.service";
import { AuditService } from "../audit/audit.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { decryptSecret, encryptSecret } from "../auth/totp";
import { organizationAdministrators, requireRoles } from "../common/authorization";
import { assertSafeDestination, outboundPolicy, UnsafeUrlError } from "../common/safe-http";
import { PrismaService } from "../database/prisma.service";
import { MailService } from "../mail/mail.service";
import { channelSecretPurpose } from "./constants";
import { isSlackWebhookUrl, type IncidentSummary } from "./messages";
import type { CreateChannelDto, UpdateChannelDto } from "./notifications.dto";
import { sendNotification } from "./sender";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Injectable()
export class NotificationsService {
  private readonly key: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly usage: UsageService,
  ) {
    this.key = config.get<string>("TWO_FACTOR_KEY") || config.getOrThrow<string>("JWT_ACCESS_SECRET");
  }

  /** What is safe to show: never the address itself, which for Slack is a secret. */
  private view(channel: {
    id: string;
    type: string;
    name: string;
    target: string;
    events: string[];
    minSeverity: string | null;
    enabled: boolean;
    createdAt: Date;
  }) {
    let hint = "";
    try {
      const target = decryptSecret(channel.target, this.key, channelSecretPurpose);
      hint = channel.type === "EMAIL" ? target.replace(/^(.).*(@.*)$/, "$1***$2") : new URL(target).hostname;
    } catch {
      hint = "unreadable";
    }
    return {
      id: channel.id,
      type: channel.type,
      name: channel.name,
      destination: hint,
      events: channel.events,
      minSeverity: channel.minSeverity,
      enabled: channel.enabled,
      createdAt: channel.createdAt.toISOString(),
    };
  }

  async list(auth: AuthenticatedUser) {
    const channels = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.notificationChannel.findMany({ orderBy: { createdAt: "asc" } }),
    );
    return channels.map((channel) => this.view(channel));
  }

  async create(auth: AuthenticatedUser, input: CreateChannelDto) {
    requireRoles(auth, organizationAdministrators);
    await this.usage.assertCanAdd(auth.organizationId, "notificationChannels");
    const target = input.target.trim();
    await this.checkTarget(input.type, target);
    // Shown once, so the receiver can be set up to check signatures.
    const signingSecret = input.type === "WEBHOOK" ? `whsec_${randomBytes(24).toString("base64url")}` : null;
    const created = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.notificationChannel.create({
        data: {
          organizationId: auth.organizationId,
          type: input.type,
          name: input.name.trim(),
          target: encryptSecret(target, this.key, channelSecretPurpose),
          signingSecret: signingSecret ? encryptSecret(signingSecret, this.key, channelSecretPurpose) : null,
          ...(input.events ? { events: [...new Set(input.events)] } : {}),
          minSeverity: input.minSeverity ?? null,
        },
      }),
    );
    await this.audit.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: "notification_channel.created",
      resourceType: "notification_channel",
      resourceId: created.id,
      details: { type: input.type, name: created.name },
    });
    return { ...this.view(created), ...(signingSecret ? { signingSecret } : {}) };
  }

  async update(auth: AuthenticatedUser, channelId: string, input: UpdateChannelDto) {
    requireRoles(auth, organizationAdministrators);
    const updated = await this.prisma.withOrganization(auth.organizationId, async (transaction) => {
      const found = await transaction.notificationChannel.findUnique({ where: { id: channelId } });
      if (!found) throw new NotFoundException("Notification channel not found.");
      return transaction.notificationChannel.update({
        where: { id: channelId },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          ...(input.events ? { events: [...new Set(input.events)] } : {}),
          ...(input.minSeverity !== undefined ? { minSeverity: input.minSeverity } : {}),
        },
      });
    });
    await this.audit.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: "notification_channel.updated",
      resourceType: "notification_channel",
      resourceId: channelId,
    });
    return this.view(updated);
  }

  async remove(auth: AuthenticatedUser, channelId: string): Promise<void> {
    requireRoles(auth, organizationAdministrators);
    const result = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.notificationChannel.deleteMany({ where: { id: channelId } }),
    );
    if (result.count === 0) throw new NotFoundException("Notification channel not found.");
    await this.audit.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: "notification_channel.deleted",
      resourceType: "notification_channel",
      resourceId: channelId,
    });
  }

  /** Sends a made-up incident right now, so a person can see that the channel works. */
  async test(auth: AuthenticatedUser, channelId: string) {
    requireRoles(auth, organizationAdministrators);
    const channel = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.notificationChannel.findUnique({ where: { id: channelId } }),
    );
    if (!channel) throw new NotFoundException("Notification channel not found.");
    const sample: IncidentSummary = {
      id: "00000000-0000-4000-8000-000000000000",
      title: "Test notification from Integris",
      severity: "LOW",
      status: "DETECTED",
      category: "UNKNOWN",
      environment: "DEVELOPMENT",
      integrationName: "Example integration",
      firstSeenAt: new Date().toISOString(),
      resolvedAt: null,
    };
    try {
      const result = await sendNotification(
        { config: this.config, mail: this.mail },
        channel,
        "incident.opened",
        sample,
        "test",
      );
      return { ok: true, ...(result.responseStatus ? { responseStatus: result.responseStatus } : {}) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message.slice(0, 300) : "Failed." };
    }
  }

  async deliveries(auth: AuthenticatedUser, limit: number) {
    requireRoles(auth, organizationAdministrators);
    const rows = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.notificationDelivery.findMany({
        orderBy: { createdAt: "desc" },
        take: Math.min(Math.max(limit, 1), 100),
        include: { channel: { select: { name: true, type: true } } },
      }),
    );
    return rows.map((row) => ({
      id: row.id,
      channel: row.channel.name,
      type: row.channel.type,
      incidentId: row.incidentId,
      event: row.event,
      status: row.status,
      attempts: row.attempts,
      lastError: row.lastError,
      responseStatus: row.responseStatus,
      createdAt: row.createdAt.toISOString(),
      sentAt: row.sentAt?.toISOString() ?? null,
    }));
  }

  private async checkTarget(type: string, target: string): Promise<void> {
    if (type === "EMAIL") {
      if (!emailPattern.test(target) || target.length > 254) {
        throw new BadRequestException("Enter a valid email address.");
      }
      return;
    }
    if (type === "SLACK" && !isSlackWebhookUrl(target)) {
      throw new BadRequestException("A Slack address starts with https://hooks.slack.com/.");
    }
    try {
      await assertSafeDestination(
        target,
        outboundPolicy({
          NODE_ENV: this.config.get<string>("NODE_ENV"),
          ALLOW_PRIVATE_OUTBOUND: this.config.get<string>("ALLOW_PRIVATE_OUTBOUND"),
        }),
      );
    } catch (error) {
      if (error instanceof UnsafeUrlError) throw new BadRequestException(error.message);
      // The name did not resolve, or DNS failed.
      throw new BadRequestException("That address could not be reached by name. Check it and try again.");
    }
  }
}
