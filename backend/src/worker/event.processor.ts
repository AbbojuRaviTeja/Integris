import { HttpException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue, UnrecoverableError, Worker, type Job } from "bullmq";
import { Redis } from "ioredis";
import { CacheService } from "../cache/cache.service";
import { traced } from "../tracing/batch-trace";
import {
  anomalyJobName,
  defaultRedisUrl,
  eventQueueName,
  ingestJobName,
  recoveryJobName,
  type AnomalyJob,
  type IngestJob,
  type RecoveryJob,
} from "../events/event-queue";
import { EventsService } from "../events/events.service";
import { recoveryQuietMs } from "../events/failure-rules";
import { batchesProcessed, processingDelay, queueJobs } from "../observability/metrics";
import { DeadLetterService } from "./dead-letter.service";
import { failureReason } from "./failure-reason";

const minuteMs = 60_000;
const defaultConcurrency = 5;

/** Takes queued batches and stores them, detecting incidents. Safe to retry. */
@Injectable()
export class EventProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventProcessor.name);
  private redis: Redis | undefined;
  private worker: Worker<IngestJob | RecoveryJob> | undefined;
  private queue: Queue<RecoveryJob> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private processed = 0;

  constructor(
    private readonly events: EventsService,
    private readonly config: ConfigService,
    private readonly deadLetters: DeadLetterService,
    private readonly cache: CacheService,
  ) {}

  onModuleInit() {
    const concurrency = Number(this.config.get("WORKER_CONCURRENCY", defaultConcurrency));
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new Error("WORKER_CONCURRENCY must be a positive integer.");
    }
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
            const recovery = await this.events.checkRecovery(organizationId, integrationId);
            if (recovery.resolved.length) {
              await this.cache.invalidate(organizationId, "dashboard");
            }
            return recovery;
          }
          if (job.name === anomalyJobName) {
            return await this.runAnomalyCheck(job.data as unknown as AnomalyJob);
          }
          return await this.processBatch(job.data as IngestJob);
        } catch (error) {
          // A rejected batch (for example, a deleted integration) will never succeed.
          if (error instanceof HttpException && error.getStatus() < 500) {
            throw new UnrecoverableError(error.message);
          }
          this.logger.warn(`Job ${job.id} attempt failed: ${String(error)}`);
          // The reason is shown to the workspace, so it must not carry internal details.
          throw new Error(failureReason(error));
        }
      },
      { connection: this.redis, concurrency },
    );
    this.worker.on("completed", (job, result) => {
      this.processed += 1;
      if (job.name === ingestJobName) {
        batchesProcessed.inc({ result: "success" });
        processingDelay.observe(Math.max(0, Date.now() - job.timestamp) / 1000);
      }
      this.logger.log(`Job ${job.id} processed: ${JSON.stringify(result)}`);
    });
    this.worker.on("failed", (job, error) => {
      this.logger.error(`Job ${job?.id} failed: ${error.message}`);
      if (job?.name === ingestJobName) {
        // Only the last failure matters for the success rate: earlier ones are retried.
        if (job.attemptsMade >= (job.opts.attempts ?? 1) || error instanceof UnrecoverableError) {
          batchesProcessed.inc({ result: "failure" });
        }
        void this.deadLetters.keepIfFinished(job as Job<IngestJob>);
      }
    });
    this.worker.on("error", (error) => this.logger.warn(`Worker: ${error.message}`));
    this.timer = setInterval(() => void this.everyMinute(), minuteMs);
    void this.everyMinute();
    this.logger.log("Waiting for events.");
  }

  /**
   * Stores one batch and does everything that follows from it. Used for batches from both
   * the Redis queue and Kafka. Safe to run again.
   */
  processBatch(job: IngestJob) {
    const attributes = { "integris.batch_id": job.batchId, "integris.events": job.events.length };
    return traced(job.trace, attributes, () => this.store(job));
  }

  private async store({ apiKey, events, batchId, replay }: IngestJob) {
    const { recoveryChecks, anomalyChecks, ...result } = await this.events.ingest(apiKey, events);
    for (const check of anomalyChecks) {
      await this.scheduleAnomalyCheck({ organizationId: apiKey.organizationId, ...check });
    }
    for (const check of recoveryChecks) {
      await this.scheduleRecoveryCheck(apiKey.organizationId, check);
    }
    // Incidents should show up at once; other numbers can wait for the cache to expire.
    if (result.incidents.length || result.resolved.length) {
      await this.cache.invalidate(apiKey.organizationId, "dashboard");
    }
    if (replay) {
      await this.deadLetters.markReplayed(apiKey.organizationId, batchId);
    }
    return result;
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.worker?.close();
    await this.queue?.close();
    this.redis?.disconnect();
  }

  /** Reports how far behind the worker is, and picks up any failed jobs left in Redis. */
  private async everyMinute(): Promise<void> {
    const queue = this.queue;
    if (!queue) return;
    try {
      const counts = await queue.getJobCounts("waiting", "active", "delayed", "failed");
      this.logger.log(
        `Queue: ${JSON.stringify(counts)}, processed since last report: ${this.processed}`,
      );
      this.processed = 0;
      for (const [state, count] of Object.entries(counts)) queueJobs.set({ state }, count);
      await this.deadLetters.sweep(queue as unknown as Queue<IngestJob>);
    } catch (error) {
      this.logger.warn(`Queue report failed: ${String(error)}`);
    }
  }

  private async runAnomalyCheck({ organizationId, integrationId, periodEnd }: AnomalyJob) {
    const { periodMinutes, ...result } = await this.events.checkAnomalies(
      organizationId,
      integrationId,
      periodEnd,
    );
    if (result.opened.length || result.resolved.length) {
      await this.cache.invalidate(organizationId, "dashboard");
    }
    // Check the next period too, so that traffic stopping altogether is noticed.
    if (periodMinutes) {
      await this.scheduleAnomalyCheck({
        organizationId,
        integrationId,
        periodEnd: periodEnd + periodMinutes * 60_000,
      });
    }
    return result;
  }

  /** One check per integration and period, a few seconds after the period ends. */
  private async scheduleAnomalyCheck(check: AnomalyJob): Promise<void> {
    await (this.queue as unknown as Queue<AnomalyJob> | undefined)?.add(anomalyJobName, check, {
      jobId: `anomaly-${check.integrationId}-${check.periodEnd}`,
      delay: Math.max(0, check.periodEnd + 5000 - Date.now()),
      attempts: 5,
      backoff: { type: "exponential", delay: 1000 },
      removeOnComplete: true,
      removeOnFail: 1000,
    });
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
