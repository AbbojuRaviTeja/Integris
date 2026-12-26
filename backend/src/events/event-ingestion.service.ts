import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { UsageService } from "../billing/usage.service";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { CacheService } from "../cache/cache.service";
import { PrismaService } from "../database/prisma.service";
import { batchesByIntegration, batchMessage } from "../kafka/batch-message";
import { KafkaService } from "../kafka/kafka.service";
import { topics, usingKafka } from "../kafka/topics";
import { currentTrace } from "../tracing/batch-trace";
import {
  defaultRedisUrl,
  eventQueueName,
  ingestJobName,
  ingestJobOptions,
  type IngestJob,
} from "./event-queue";
import type { IngestEventDto } from "./events.dto";
import type { ApiKeyPrincipal } from "./events.types";

const defaultEventsPerMinute = 6000;
/** Batches allowed to wait for the worker before new ones are turned away. */
const defaultMaxQueueDepth = 10_000;
const integrationIdsCacheSeconds = 60;

/**
 * Checks incoming events and hands them to the worker, through the Redis queue or, when
 * switched on, through Kafka.
 */
@Injectable()
export class EventIngestionService implements OnModuleDestroy {
  private readonly logger = new Logger(EventIngestionService.name);
  private readonly redis: Redis;
  private readonly queue: Queue<IngestJob>;
  private readonly eventsPerMinute: number;
  private readonly maxQueueDepth: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly kafka: KafkaService,
    private readonly usage: UsageService,
    config: ConfigService,
  ) {
    this.eventsPerMinute = Number(
      config.get("INGEST_RATE_LIMIT_PER_MINUTE", defaultEventsPerMinute),
    );
    if (!Number.isInteger(this.eventsPerMinute) || this.eventsPerMinute < 1) {
      throw new Error("INGEST_RATE_LIMIT_PER_MINUTE must be a positive integer.");
    }
    this.maxQueueDepth = Number(config.get("INGEST_MAX_QUEUE_DEPTH", defaultMaxQueueDepth));
    if (!Number.isInteger(this.maxQueueDepth) || this.maxQueueDepth < 1) {
      throw new Error("INGEST_MAX_QUEUE_DEPTH must be a positive integer.");
    }
    // Fail requests quickly when Redis is down; clients retry them.
    this.redis = new Redis(config.get<string>("REDIS_URL", defaultRedisUrl), {
      maxRetriesPerRequest: 1,
      commandTimeout: 3000,
    });
    this.redis.on("error", (error) => this.logger.warn(`Redis: ${error.message}`));
    this.queue = new Queue<IngestJob>(eventQueueName, {
      connection: this.redis,
      defaultJobOptions: ingestJobOptions,
    });
    this.queue.on("error", (error) => this.logger.warn(`Queue: ${error.message}`));
  }

  async onModuleDestroy() {
    await this.queue.close();
    this.redis.disconnect();
  }

  async accept(apiKey: ApiKeyPrincipal, events: IngestEventDto[]) {
    await this.validate(apiKey, events);
    const receivedAt = new Date().toISOString();
    // Stamp now, so time spent waiting in the queue does not shift the event.
    const stamped = events.map((event) => ({
      ...event,
      timestamp: event.timestamp ?? receivedAt,
    }));
    await this.whileQueueIsAvailable(async () => {
      // Kafka keeps its backlog on disk, so only the Redis queue needs a depth limit.
      if (!usingKafka()) await this.refuseWhenOverloaded();
      await this.enforceRateLimit(apiKey.id, events.length);
      await this.usage.reserveEvents(apiKey.organizationId, events.length);
      const trace = currentTrace();
      const carried = trace ? { trace } : {};
      if (usingKafka()) {
        await this.kafka.publish(
          topics.events,
          batchesByIntegration(apiKey, stamped).map((batch) =>
            batchMessage({ ...batch, ...carried }),
          ),
        );
      } else {
        await this.queue.add(ingestJobName, {
          batchId: randomUUID(),
          apiKey,
          events: stamped,
          ...carried,
        });
      }
    });
    return { queued: events.length };
  }

  /** Queues a failed batch again. It skips the rate limit, which it already passed once. */
  async replay(job: IngestJob): Promise<void> {
    await this.whileQueueIsAvailable(async () => {
      const again = { ...job, replay: true };
      if (usingKafka()) await this.kafka.publish(topics.events, [batchMessage(again)]);
      else await this.queue.add(ingestJobName, again);
    });
  }

  private async whileQueueIsAvailable(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`Could not queue events: ${String(error)}`);
      throw new ServiceUnavailableException("Event ingestion is temporarily unavailable.");
    }
  }

  /**
   * Backpressure: when the worker falls far behind, ask senders to retry later instead of
   * filling Redis until it runs out of memory.
   */
  private async refuseWhenOverloaded(): Promise<void> {
    const counts = await this.queue.getJobCounts("waiting", "prioritized", "delayed");
    const depth = Object.values(counts).reduce((total, count) => total + count, 0);
    if (depth >= this.maxQueueDepth) {
      this.logger.warn(`Refusing events: ${depth} batches are waiting.`);
      throw new ServiceUnavailableException("Event ingestion is busy. Retry shortly.");
    }
  }

  /** Rejects bad requests up front, because the caller cannot see worker failures. */
  private async validate(apiKey: ApiKeyPrincipal, events: IngestEventDto[]): Promise<void> {
    const integrationIds = [...new Set(events.map((event) => event.integrationId))];
    if (apiKey.integrationId && integrationIds.some((id) => id !== apiKey.integrationId)) {
      throw new ForbiddenException("This API key is restricted to a different integration.");
    }
    const latestAllowed = Date.now() + 5 * 60 * 1000;
    if (events.some((event) => event.timestamp && Date.parse(event.timestamp) > latestAllowed)) {
      throw new BadRequestException(
        "Event timestamps cannot be more than five minutes in the future.",
      );
    }
    if (!(await this.allInWorkspace(apiKey.organizationId, integrationIds))) {
      throw new BadRequestException("One or more integration IDs are not in this workspace.");
    }
  }

  /** Asked on every request, so the workspace's integration IDs are cached. */
  private async allInWorkspace(organizationId: string, integrationIds: string[]): Promise<boolean> {
    const known = new Set(
      await this.cache.remember(
        organizationId,
        "integrations",
        "ids",
        integrationIdsCacheSeconds,
        async () => {
          const rows = await this.prisma.withOrganization(organizationId, (transaction) =>
            transaction.integration.findMany({ select: { id: true } }),
          );
          return rows.map((row) => row.id);
        },
      ),
    );
    if (integrationIds.every((id) => known.has(id))) return true;
    // The cache may be behind, so only the database can say no.
    const found = await this.prisma.withOrganization(organizationId, (transaction) =>
      transaction.integration.count({ where: { id: { in: integrationIds } } }),
    );
    return found === integrationIds.length;
  }

  /** Fixed one-minute window per API key, counted in events. */
  private async enforceRateLimit(apiKeyId: string, count: number): Promise<void> {
    const now = Date.now();
    const key = `integris:ratelimit:${apiKeyId}:${Math.floor(now / 60_000)}`;
    const results = await this.redis.multi().incrby(key, count).expire(key, 120).exec();
    const [error, used] = results?.[0] ?? [new Error("Rate limit check failed."), 0];
    if (error) throw error;
    if (Number(used) > this.eventsPerMinute) {
      const retryAfter = 60 - Math.floor((now % 60_000) / 1000);
      throw new HttpException(
        `Rate limit of ${this.eventsPerMinute} events per minute exceeded. Retry in ${retryAfter} seconds.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
