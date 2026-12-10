import { HttpException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue, UnrecoverableError, Worker } from "bullmq";
import { Redis } from "ioredis";
import {
  defaultRedisUrl,
  eventQueueName,
  recoveryJobName,
  type IngestJob,
  type RecoveryJob,
} from "../events/event-queue";
import { EventsService } from "../events/events.service";
import { recoveryQuietMs } from "../events/failure-rules";

const minuteMs = 60_000;

/** Takes queued batches and stores them, detecting incidents. Safe to retry. */
@Injectable()
export class EventProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventProcessor.name);
  private redis: Redis | undefined;
  private worker: Worker<IngestJob | RecoveryJob> | undefined;
  private queue: Queue<RecoveryJob> | undefined;

  constructor(
    private readonly events: EventsService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    this.redis = new Redis(this.config.get<string>("REDIS_URL", defaultRedisUrl), {
      maxRetriesPerRequest: null,
    });
    this.redis.on("error", (error) => this.logger.warn(`Redis: ${error.message}`));
    this.queue = new Queue<RecoveryJob>(eventQueueName, { connection: this.redis });
    this.queue.on("error", (error) => this.logger.warn(`Queue: ${error.message}`));
    this.worker = new Worker<IngestJob | RecoveryJob>(
      eventQueueName,
      async (job) => {
        try {
          if (job.name === recoveryJobName) {
            const { organizationId, integrationId } = job.data as RecoveryJob;
            return await this.events.checkRecovery(organizationId, integrationId);
          }
          const { apiKey, events } = job.data as IngestJob;
          const { recoveryChecks, ...result } = await this.events.ingest(apiKey, events);
          for (const check of recoveryChecks) {
            await this.scheduleRecoveryCheck(apiKey.organizationId, check);
          }
          return result;
        } catch (error) {
          // A rejected batch (for example, a deleted integration) will never succeed.
          if (error instanceof HttpException && error.getStatus() < 500) {
            throw new UnrecoverableError(error.message);
          }
          throw error;
        }
      },
      { connection: this.redis, concurrency: 5 },
    );
    this.worker.on("completed", (job, result) =>
      this.logger.log(`Job ${job.id} processed: ${JSON.stringify(result)}`),
    );
    this.worker.on("failed", (job, error) =>
      this.logger.error(`Job ${job?.id} failed: ${error.message}`),
    );
    this.worker.on("error", (error) => this.logger.warn(`Worker: ${error.message}`));
    this.logger.log("Waiting for events.");
  }

  async onModuleDestroy() {
    await this.worker?.close();
    await this.queue?.close();
    this.redis?.disconnect();
  }

  /** At most one check per integration for each minute in which failures arrived. */
  private async scheduleRecoveryCheck(
    organizationId: string,
    { integrationId, lastSeenAt }: { integrationId: string; lastSeenAt: Date },
  ): Promise<void> {
    const minute = Math.floor(lastSeenAt.getTime() / minuteMs);
    const runAt = (minute + 1) * minuteMs + recoveryQuietMs + 1000;
    await this.queue?.add(
      recoveryJobName,
      { organizationId, integrationId },
      {
        jobId: `recovery-${integrationId}-${minute}`,
        delay: Math.max(0, runAt - Date.now()),
        attempts: 5,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: 1000,
        removeOnFail: 5000,
      },
    );
  }
}
