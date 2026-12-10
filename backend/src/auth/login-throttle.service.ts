import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash } from "node:crypto";
import { Redis } from "ioredis";
import { defaultRedisUrl } from "../events/event-queue";

const windowSeconds = 15 * 60;
// Wrong passwords for one email from one network address.
const attemptsPerAddress = 5;
// Backstop against guessing from many addresses (or a forged address).
const attemptsPerEmail = 20;

type Counter = { key: string; limit: number; used: number };

export type LoginAttempt = { address: Counter; email: Counter };

/** Blocks password guessing: too many wrong passwords pause sign-in for 15 minutes. */
@Injectable()
export class LoginThrottleService implements OnModuleDestroy {
  private readonly logger = new Logger(LoginThrottleService.name);
  private readonly redis: Redis;

  constructor(config: ConfigService) {
    this.redis = new Redis(config.get<string>("REDIS_URL", defaultRedisUrl), {
      maxRetriesPerRequest: 1,
      commandTimeout: 3000,
    });
    this.redis.on("error", (error) => this.logger.warn(`Redis: ${error.message}`));
  }

  onModuleDestroy() {
    this.redis.disconnect();
  }

  /**
   * Call before checking the password. Counting up front means parallel guesses cannot
   * slip past the limit.
   */
  async begin(email: string, clientAddress: string): Promise<LoginAttempt> {
    const address = await this.count(`${email}\n${clientAddress}`, attemptsPerAddress);
    const overall = await this.count(email, attemptsPerEmail);
    return { address, email: overall };
  }

  /** Call after a wrong password. Throws once this attempt used up the limit. */
  async failed(attempt: LoginAttempt): Promise<void> {
    for (const counter of [attempt.address, attempt.email]) {
      if (counter.used === counter.limit) {
        // The block lasts the full period from the attempt that triggered it.
        await this.run(() => this.redis.expire(counter.key, windowSeconds));
        throw this.blocked(windowSeconds);
      }
    }
  }

  /** Takes back an attempt that was neither right nor wrong. Earlier ones still count. */
  async release(attempt: LoginAttempt): Promise<void> {
    await this.run(() => this.redis.multi().decr(attempt.address.key).decr(attempt.email.key).exec());
  }

  /** Call after a correct password. */
  async succeeded(attempt: LoginAttempt): Promise<void> {
    await this.run(() =>
      this.redis
        .multi()
        .del(attempt.address.key)
        .set(attempt.email.key, 0, "EX", windowSeconds, "NX")
        .decr(attempt.email.key)
        .exec(),
    );
  }

  private async count(subject: string, limit: number): Promise<Counter> {
    // Hashed so email addresses are not stored in Redis.
    const key = `integris:login:${createHash("sha256").update(subject).digest("hex")}`;
    const used = await this.run(async () => {
      const results = await this.redis
        .multi()
        .set(key, 0, "EX", windowSeconds, "NX")
        .incr(key)
        .exec();
      const [error, value] = results?.[1] ?? [new Error("Sign-in limit check failed."), 0];
      if (error) throw error;
      return Number(value);
    });
    if (used > limit) {
      const remaining = await this.run(() => this.redis.ttl(key));
      throw this.blocked(remaining > 0 ? remaining : windowSeconds);
    }
    return { key, limit, used };
  }

  /** Without Redis the limit cannot be enforced, so sign-in is refused. */
  private async run<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      this.logger.error(`Could not check the sign-in limit: ${String(error)}`);
      throw new ServiceUnavailableException("Sign-in is temporarily unavailable.");
    }
  }

  private blocked(seconds: number): HttpException {
    const minutes = Math.ceil(seconds / 60);
    return new HttpException(
      `Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
