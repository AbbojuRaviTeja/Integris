import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Redis } from "ioredis";
import { defaultRedisUrl } from "../events/event-queue";

export type RateLimitPolicy = {
  /** Used in the Redis key and in the setting that overrides the limit. */
  name: string;
  limit: number;
  windowSeconds: number;
  /**
   * When Redis is down: true refuses the request (for things an attacker gains from, such
   * as sending email); false lets it through (everything else stays available).
   */
  failClosed: boolean;
};

/** Limits for the endpoints an attacker would hammer. Each can be raised with an environment setting. */
export const rateLimitPolicies = {
  general: { name: "general", limit: 600, windowSeconds: 60, failClosed: false },
  register: { name: "register", limit: 20, windowSeconds: 3600, failClosed: true },
  passwordReset: { name: "password-reset", limit: 10, windowSeconds: 3600, failClosed: true },
  verifyEmail: { name: "verify-email", limit: 20, windowSeconds: 3600, failClosed: true },
  sensitive: { name: "sensitive", limit: 20, windowSeconds: 600, failClosed: true },
} as const satisfies Record<string, RateLimitPolicy>;

export type RateLimitDecision = { allowed: boolean; retryAfterSeconds: number };

/** Counts requests per caller in fixed windows. Redis keeps the counts, so every API copy shares them. */
@Injectable()
export class RateLimitService implements OnModuleDestroy {
  private readonly logger = new Logger(RateLimitService.name);
  private readonly redis: Redis;

  constructor(private readonly config: ConfigService) {
    this.redis = new Redis(config.get<string>("REDIS_URL", defaultRedisUrl), {
      maxRetriesPerRequest: 1,
      commandTimeout: 1000,
    });
    this.redis.on("error", (error) => this.logger.warn(`Redis: ${error.message}`));
  }

  onModuleDestroy() {
    this.redis.disconnect();
  }

  /** The policy's limit, or the one set in RATE_LIMIT_<NAME> (requests per window). */
  limitFor(policy: RateLimitPolicy): number {
    const key = `RATE_LIMIT_${policy.name.toUpperCase().replace(/-/g, "_")}`;
    const configured = Number(this.config.get(key, policy.limit));
    return Number.isInteger(configured) && configured > 0 ? configured : policy.limit;
  }

  /** Counts this request. `subject` is whoever is being limited, such as an address or an email. */
  async consume(policy: RateLimitPolicy, subject: string): Promise<RateLimitDecision> {
    const window = Math.floor(Date.now() / 1000 / policy.windowSeconds);
    // Not the subject itself: an email address should not sit in Redis.
    const key = `integris:rl:${policy.name}:${hash(subject)}:${window}`;
    try {
      const results = await this.redis
        .multi()
        .incr(key)
        .expire(key, policy.windowSeconds + 5, "NX")
        .exec();
      const used = Number(results?.[0]?.[1] ?? 0);
      if (!results || results[0]?.[0]) throw results?.[0]?.[0] ?? new Error("no result");
      const retryAfterSeconds =
        policy.windowSeconds - (Math.floor(Date.now() / 1000) % policy.windowSeconds);
      return { allowed: used <= this.limitFor(policy), retryAfterSeconds };
    } catch (error) {
      this.logger.error(`Rate limit check failed (${policy.name}): ${String(error)}`);
      return { allowed: !policy.failClosed, retryAfterSeconds: 30 };
    }
  }
}

import { createHash } from "node:crypto";
function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 32);
}
