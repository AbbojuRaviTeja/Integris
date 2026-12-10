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
import { ConfigService } from "@nestjs/config";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { PrismaService } from "../database/prisma.service";
import { defaultRedisUrl, eventQueueName, type IngestJob } from "./event-queue";
import type { IngestEventDto } from "./events.dto";
import type { ApiKeyPrincipal } from "./events.types";

const defaultEventsPerMinute = 6000;

/** Checks incoming events and hands them to the worker through the Redis queue. */
@Injectable()
export class EventIngestionService implements OnModuleDestroy {
  private readonly logger = new Logger(EventIngestionService.name);
  private readonly redis: Redis;
  private readonly queue: Queue<IngestJob>;
  private readonly eventsPerMinute: number;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.eventsPerMinute = Number(
      config.get("INGEST_RATE_LIMIT_PER_MINUTE", defaultEventsPerMinute),
    );
    if (!Number.isInteger(this.eventsPerMinute) || this.eventsPerMinute < 1) {
      throw new Error("INGEST_RATE_LIMIT_PER_MINUTE must be a positive integer.");
    }
    // Fail requests quickly when Redis is down; clients retry them.
    this.redis = new Redis(config.get<string>("REDIS_URL", defaultRedisUrl), {
      maxRetriesPerRequest: 1,
      commandTimeout: 3000,
    });
    this.redis.on("error", (error) => this.logger.warn(`Redis: ${error.message}`));
    this.queue = new Queue<IngestJob>(eventQueueName, {
      connection: this.redis,
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: 1000,
        removeOnFail: 5000,
      },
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
    try {
      await this.enforceRateLimit(apiKey.id, events.length);
      await this.queue.add("ingest", {
        apiKey,
        // Stamp now, so time spent waiting in the queue does not shift the event.
        events: events.map((event) => ({ ...event, timestamp: event.timestamp ?? receivedAt })),
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`Could not queue events: ${String(error)}`);
      throw new ServiceUnavailableException("Event ingestion is temporarily unavailable.");
    }
    return { queued: events.length };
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
    const found = await this.prisma.withOrganization(apiKey.organizationId, (transaction) =>
      transaction.integration.count({ where: { id: { in: integrationIds } } }),
    );
    if (found !== integrationIds.length) {
      throw new BadRequestException("One or more integration IDs are not in this workspace.");
    }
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
