import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { Redis } from "ioredis";
import { defaultRedisUrl } from "../events/event-queue";

export type CacheArea = "dashboard" | "integrations";

/** How long one request may hold the right to rebuild an entry. */
const lockMs = 5000;
/** How long other requests wait for that rebuild before doing the work themselves. */
const waitMs = 2000;
const waitStepMs = 50;
/** Must be longer than any entry lives. */
const versionSeconds = 24 * 60 * 60;

const releaseOwnLock = `
  if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) end
  return 0
`;

/**
 * A cache-aside cache in Redis: look in Redis first, and on a miss read the database and
 * keep the answer for a while. The database stays the source of truth, so every Redis
 * problem is handled by reading the database instead.
 *
 * Each workspace and area has a version number that is part of the entry's key. Raising it
 * invalidates every entry at once, including one that a slow request is still writing.
 */
@Injectable()
export class CacheService implements OnModuleDestroy {
  private readonly logger = new Logger(CacheService.name);
  private readonly redis: Redis;
  private readonly loading = new Map<string, Promise<unknown>>();
  private lastWarning = 0;

  constructor(config: ConfigService) {
    // A cache that makes requests wait is worse than none, so give up quickly.
    this.redis = new Redis(config.get<string>("REDIS_URL", defaultRedisUrl), {
      maxRetriesPerRequest: 1,
      commandTimeout: 500,
    });
    this.redis.on("error", (error) => this.warn(error));
  }

  onModuleDestroy() {
    this.redis.disconnect();
  }

  /**
   * Returns the cached value, or calls `load` and caches its result for about
   * `ttlSeconds`. The value must survive a round trip through JSON.
   */
  async remember<T>(
    organizationId: string,
    area: CacheArea,
    name: string,
    ttlSeconds: number,
    load: () => Promise<T>,
  ): Promise<T> {
    if (ttlSeconds <= 0) return load();
    let key: string;
    try {
      const version = (await this.redis.get(versionKey(organizationId, area))) ?? "0";
      key = `integris:cache:${organizationId}:${area}:${version}:${name}`;
      const cached = await this.redis.get(key);
      if (cached !== null) return JSON.parse(cached) as T;
    } catch (error) {
      this.warn(error);
      return load();
    }

    // Stampede protection: requests in this process share one rebuild.
    const running = this.loading.get(key);
    if (running) return running as Promise<T>;
    const rebuild = this.rebuild(key, ttlSeconds, load).finally(() => this.loading.delete(key));
    this.loading.set(key, rebuild);
    return rebuild;
  }

  /** Call after changing data that is cached. Never fails the change itself. */
  async invalidate(organizationId: string, ...areas: CacheArea[]): Promise<void> {
    try {
      for (const area of areas) {
        const key = versionKey(organizationId, area);
        await this.redis.multi().incr(key).expire(key, versionSeconds).exec();
      }
    } catch (error) {
      // The old entries stay until they expire.
      this.warn(error);
    }
  }

  /** Stampede protection between processes: one takes a lock, the others wait for it. */
  private async rebuild<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    const lock = `${key}:lock`;
    const token = randomUUID();
    let locked = false;
    try {
      locked = (await this.redis.set(lock, token, "PX", lockMs, "NX")) === "OK";
      if (!locked) {
        for (let waited = 0; waited < waitMs; waited += waitStepMs) {
          await sleep(waitStepMs);
          const cached = await this.redis.get(key);
          if (cached !== null) return JSON.parse(cached) as T;
        }
      }
    } catch (error) {
      this.warn(error);
    }

    try {
      const value = await load();
      // Spread expiry times so that many entries do not run out at the same moment.
      const ttlMs = Math.round(ttlSeconds * 1000 * (1 + Math.random() * 0.1));
      await this.redis.set(key, JSON.stringify(value), "PX", ttlMs).catch((error) => {
        this.warn(error);
      });
      return value;
    } finally {
      if (locked) {
        await this.redis.eval(releaseOwnLock, 1, lock, token).catch((error) => this.warn(error));
      }
    }
  }

  /** At most one warning every few seconds while Redis is unreachable. */
  private warn(error: unknown): void {
    if (Date.now() - this.lastWarning < 10_000) return;
    this.lastWarning = Date.now();
    this.logger.warn(`Cache unavailable, reading the database instead: ${String(error)}`);
  }
}

function versionKey(organizationId: string, area: CacheArea): string {
  return `integris:cache-version:${organizationId}:${area}`;
}
