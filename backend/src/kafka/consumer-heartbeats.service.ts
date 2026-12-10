import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { defaultRedisUrl } from "../events/event-queue";

const prefix = "integris:kafka-consumer:";
export const heartbeatMs = 3000;
const expiresMs = 10_000;

/**
 * Each worker that is reading from Kafka keeps a key in Redis alive, so the API can tell
 * whether anyone is. (Asking Kafka itself is avoided: the client library's describeGroups
 * call crashes the process if the broker goes away.)
 */
@Injectable()
export class ConsumerHeartbeats implements OnModuleDestroy {
  private readonly logger = new Logger(ConsumerHeartbeats.name);
  private readonly redis: Redis;
  private readonly key = prefix + randomUUID();

  constructor(config: ConfigService) {
    this.redis = new Redis(config.get<string>("REDIS_URL", defaultRedisUrl), {
      maxRetriesPerRequest: 1,
      commandTimeout: 3000,
    });
    this.redis.on("error", (error) => this.logger.warn(`Redis: ${error.message}`));
  }

  async beat(): Promise<void> {
    await this.redis.set(this.key, "1", "PX", expiresMs);
  }

  async stop(): Promise<void> {
    await this.redis.del(this.key).catch(() => undefined);
  }

  async count(): Promise<number> {
    let cursor = "0";
    const found = new Set<string>();
    do {
      const [next, keys] = await this.redis.scan(cursor, "MATCH", `${prefix}*`, "COUNT", 500);
      cursor = next;
      for (const key of keys) found.add(key);
    } while (cursor !== "0");
    return found.size;
  }

  onModuleDestroy() {
    this.redis.disconnect();
  }
}
