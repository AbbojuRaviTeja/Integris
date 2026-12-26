import { Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { dependencyUp } from "../observability/metrics";
import { ClickHouseService } from "../analytics/clickhouse.service";
import { defaultRedisUrl, eventQueueName } from "../events/event-queue";
import { PrismaService } from "../database/prisma.service";
import { groupLag } from "../kafka/client";
import { ConsumerHeartbeats } from "../kafka/consumer-heartbeats.service";
import { KafkaService } from "../kafka/kafka.service";
import { consumerGroups, topics, usingKafka } from "../kafka/topics";

type Check = "ok" | "unavailable" | "not_configured" | "none";

/** Gives up on a dependency that does not answer, so a readiness check never hangs. */
async function within<T>(milliseconds: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timed out")), milliseconds);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const checkTimeoutMs = 2000;

@Injectable()
export class HealthService implements OnModuleDestroy {
  private readonly logger = new Logger(HealthService.name);
  private readonly redis: Redis;
  private readonly queue: Queue;

  constructor(
    config: ConfigService,
    private readonly clickhouse: ClickHouseService,
    private readonly prisma: PrismaService,
    private readonly kafka: KafkaService,
    private readonly heartbeats: ConsumerHeartbeats,
  ) {
    this.redis = new Redis(config.get<string>("REDIS_URL", defaultRedisUrl), {
      maxRetriesPerRequest: 1,
      commandTimeout: checkTimeoutMs,
    });
    this.redis.on("error", (error) => this.logger.warn(`Redis: ${error.message}`));
    this.queue = new Queue(eventQueueName, { connection: this.redis });
    this.queue.on("error", () => undefined);
  }

  async onModuleDestroy() {
    await this.queue.close().catch(() => undefined);
    this.redis.disconnect();
  }

  check() {
    return {
      status: "ok",
      service: "integris-api",
      timestamp: new Date().toISOString(),
    };
  }

  /** How events travel, and with Kafka, how far behind the consumers are. */
  async pipeline() {
    if (!usingKafka()) return { status: "ok", pipeline: "redis" };
    try {
      const kafka = await this.kafka.client();
      const partitions = await groupLag(kafka, consumerGroups.processor, topics.events);
      const lag = partitions.reduce((total, item) => total + item.lag, 0);
      const consumers = await this.heartbeats.count();
      // With no consumers, events are stored safely but nothing processes them.
      return { status: consumers ? "ok" : "degraded", pipeline: "kafka", consumers, lag };
    } catch (error) {
      throw new ServiceUnavailableException(
        { status: "error", pipeline: "kafka", broker: "unavailable" },
        { cause: error },
      );
    }
  }

  /**
   * Whether this copy of the API should receive traffic.
   *
   * Required: PostgreSQL and Redis (sign-in limits and the event queue need it). If one is down
   * the answer is 503 and the load balancer stops sending requests here.
   * Reported but not required: Kafka when it carries events (its own check is at /health/pipeline),
   * ClickHouse (analytics pages degrade without it) and the worker (events are accepted and wait
   * safely in the queue while no worker runs, so the API itself is still ready).
   */
  async readiness() {
    const [database, redis, clickhouse, worker] = await Promise.all([
      this.checkDatabase(),
      this.checkRedis(),
      this.checkClickHouse(),
      this.checkWorker(),
    ]);
    const body = {
      status: database === "ok" && redis === "ok" ? (worker === "none" ? "degraded" : "ok") : "error",
      service: "integris-api",
      database,
      redis,
      clickhouse,
      worker,
      timestamp: new Date().toISOString(),
    };
    dependencyUp.set({ dependency: "database" }, database === "ok" ? 1 : 0);
    dependencyUp.set({ dependency: "redis" }, redis === "ok" ? 1 : 0);
    if (clickhouse !== "not_configured") dependencyUp.set({ dependency: "clickhouse" }, clickhouse === "ok" ? 1 : 0);
    dependencyUp.set({ dependency: "worker" }, worker === "ok" ? 1 : 0);
    if (database !== "ok" || redis !== "ok") throw new ServiceUnavailableException(body);
    return body;
  }

  private async checkDatabase(): Promise<Check> {
    try {
      await within(checkTimeoutMs, this.prisma.$queryRaw`SELECT 1`);
      return "ok";
    } catch {
      return "unavailable";
    }
  }

  private async checkRedis(): Promise<Check> {
    try {
      await within(checkTimeoutMs, this.redis.ping());
      return "ok";
    } catch {
      return "unavailable";
    }
  }

  private async checkClickHouse(): Promise<Check> {
    if (!process.env.CLICKHOUSE_URL) return "not_configured";
    try {
      await within(checkTimeoutMs, this.clickhouse.query("SELECT 1 AS ok", {}));
      return "ok";
    } catch {
      return "unavailable";
    }
  }

  /** Is anything processing events? "none" means events wait in the queue until a worker starts. */
  private async checkWorker(): Promise<Check> {
    try {
      const count = usingKafka()
        ? await within(checkTimeoutMs, this.heartbeats.count())
        : (await within(checkTimeoutMs, this.queue.getWorkers())).length;
      return count > 0 ? "ok" : "none";
    } catch {
      return "unavailable";
    }
  }
}
