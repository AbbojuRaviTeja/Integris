import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue, UnrecoverableError, Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import { defaultRedisUrl } from "../events/event-queue";
import { PrismaService } from "../database/prisma.service";
import { MailService } from "../mail/mail.service";
import { notificationsSent } from "../observability/metrics";
import { notificationQueueName, sendJobName, sendJobOptions } from "../notifications/constants";
import type { IncidentSummary, NotificationEvent } from "../notifications/messages";
import { PermanentSendError, sendNotification } from "../notifications/sender";

type SendJob = { deliveryId: string; organizationId: string };

const sweepIntervalMs = 3000;

/**
 * Sends the notifications that incident changes left waiting in the database.
 *
 * The database row is the truth (and the history shown to the customer); the queue only
 * does the sending with retries. A sweep adds every waiting row to the queue, using the row's
 * id as the job id, so a row can never be queued twice at once.
 */
@Injectable()
export class NotificationDispatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(NotificationDispatcher.name);
  private readonly redis: Redis;
  private readonly queue: Queue<SendJob>;
  private worker: Worker<SendJob> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
  ) {
    this.redis = new Redis(config.get<string>("REDIS_URL", defaultRedisUrl), {
      maxRetriesPerRequest: null,
    });
    this.redis.on("error", (error) => this.logger.warn(`Redis: ${error.message}`));
    this.queue = new Queue<SendJob>(notificationQueueName, { connection: this.redis });
    this.queue.on("error", (error) => this.logger.warn(`Queue: ${error.message}`));
  }

  onApplicationBootstrap() {
    this.worker = new Worker<SendJob>(notificationQueueName, (job) => this.handle(job), {
      connection: this.redis.duplicate(),
      concurrency: 5,
    });
    this.worker.on("error", (error) => this.logger.warn(`Worker: ${error.message}`));
    this.worker.on("failed", (job, error) => {
      // Out of tries (or told not to retry): record the end of the story.
      if (job && (job.attemptsMade >= (job.opts.attempts ?? 1) || error instanceof UnrecoverableError)) {
        void this.markFailed(job.data, error).catch((markError) =>
          this.logger.error(`Could not record a failed notification: ${String(markError)}`),
        );
      }
    });
    this.scheduleSweep(0);
  }

  async onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.worker?.close();
    await this.queue.close();
    this.redis.disconnect();
  }

  private scheduleSweep(delayMs: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.sweep().then(
        () => this.scheduleSweep(sweepIntervalMs),
        (error) => {
          this.logger.warn(`Could not look for waiting notifications: ${String(error)}`);
          this.scheduleSweep(sweepIntervalMs * 2);
        },
      );
    }, delayMs);
  }

  private async sweep(): Promise<void> {
    const waiting = await this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.outbox_relay', 'on', true)`;
      return transaction.notificationDelivery.findMany({
        where: { status: "PENDING" },
        orderBy: { createdAt: "asc" },
        take: 200,
        select: { id: true, organizationId: true },
      });
    });
    for (const { id, organizationId } of waiting) {
      await this.queue.add(sendJobName, { deliveryId: id, organizationId }, { ...sendJobOptions, jobId: id });
    }
  }

  private async handle(job: Job<SendJob>): Promise<void> {
    const { deliveryId, organizationId } = job.data;
    const loaded = await this.prisma.withOrganization(organizationId, async (transaction) => {
      const delivery = await transaction.notificationDelivery.findUnique({
        where: { id: deliveryId },
        include: {
          channel: true,
        },
      });
      if (!delivery || delivery.status !== "PENDING") return null;
      const incident = await transaction.incident.findUnique({
        where: { id: delivery.incidentId },
        include: { integration: { select: { name: true } } },
      });
      await transaction.notificationDelivery.update({
        where: { id: deliveryId },
        data: { attempts: { increment: 1 } },
      });
      return { delivery, incident };
    });
    // Already sent or removed, or the incident is gone: nothing to do.
    if (!loaded || !loaded.incident) return;
    const { delivery, incident } = loaded;
    const summary: IncidentSummary = {
      id: incident.id,
      title: incident.title,
      severity: incident.severity,
      status: incident.status,
      category: incident.category,
      environment: incident.environment,
      integrationName: incident.integration.name,
      firstSeenAt: incident.firstSeenAt.toISOString(),
      resolvedAt: incident.resolvedAt?.toISOString() ?? null,
    };
    try {
      const result = await sendNotification(
        { config: this.config, mail: this.mail },
        delivery.channel,
        delivery.event as NotificationEvent,
        summary,
        delivery.id,
      );
      notificationsSent.inc({ type: delivery.channel.type, result: "sent" });
      await this.prisma.withOrganization(organizationId, (transaction) =>
        transaction.notificationDelivery.update({
          where: { id: deliveryId },
          data: {
            status: "SENT",
            sentAt: new Date(),
            lastError: null,
            responseStatus: result.responseStatus ?? null,
          },
        }),
      );
    } catch (error) {
      notificationsSent.inc({ type: delivery.channel.type, result: "error" });
      const message = error instanceof Error ? error.message.slice(0, 300) : "Unknown error.";
      const responseStatus = (error as { responseStatus?: number }).responseStatus ?? null;
      await this.prisma.withOrganization(organizationId, (transaction) =>
        transaction.notificationDelivery.update({
          where: { id: deliveryId },
          data: { lastError: message, responseStatus },
        }),
      );
      if (error instanceof PermanentSendError) throw new UnrecoverableError(message);
      throw error;
    }
  }

  private async markFailed(data: SendJob, error: Error): Promise<void> {
    await this.prisma.withOrganization(data.organizationId, (transaction) =>
      transaction.notificationDelivery.updateMany({
        where: { id: data.deliveryId, status: "PENDING" },
        data: { status: "FAILED", lastError: error.message.slice(0, 300) },
      }),
    );
  }
}
