import { HttpException, HttpStatus, Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Redis } from "ioredis";
import { defaultRedisUrl } from "../events/event-queue";
import { PrismaService } from "../database/prisma.service";
import { ForbiddenException } from "@nestjs/common";
import { periodOf, plans, withinLimit, type PlanName } from "./plans";

const planCacheSeconds = 60;
const counterSeconds = 40 * 24 * 60 * 60;

/**
 * Keeps a workspace inside its plan.
 *
 * The count that decides whether more events are accepted lives in Redis (fast, one call per
 * request). It is filled from the database counter, which the worker writes in the same
 * transaction that stores the events and is what a bill would be based on. If Redis loses its
 * data, the next request fills it again from the database. The Redis count includes events that
 * are later found to be duplicates, so it can run slightly ahead of the stored count; the stored
 * count is what a bill would use.
 */
@Injectable()
export class UsageService implements OnModuleDestroy {
  private readonly logger = new Logger(UsageService.name);
  private readonly redis: Redis;

  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    this.redis = new Redis(config.get<string>("REDIS_URL", defaultRedisUrl), {
      maxRetriesPerRequest: 1,
      commandTimeout: 3000,
    });
    this.redis.on("error", (error) => this.logger.warn(`Redis: ${error.message}`));
  }

  onModuleDestroy() {
    this.redis.disconnect();
  }

  async planOf(organizationId: string): Promise<PlanName> {
    const key = `plan:${organizationId}`;
    const cached = await this.redis.get(key).catch(() => null);
    if (cached) return cached as PlanName;
    const organization = await this.prisma.withOrganization(organizationId, (transaction) =>
      transaction.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: { plan: true },
      }),
    );
    await this.redis.set(key, organization.plan, "EX", planCacheSeconds).catch(() => undefined);
    return organization.plan;
  }

  /** Called when a plan changes, so the new limits apply at once. */
  async forgetPlan(organizationId: string): Promise<void> {
    await this.redis.del(`plan:${organizationId}`).catch(() => undefined);
  }

  /** Events stored this month, from the database. */
  async storedThisMonth(organizationId: string, period = periodOf(new Date())): Promise<number> {
    const row = await this.prisma.withOrganization(organizationId, (transaction) =>
      transaction.usageCounter.findUnique({
        where: { organizationId_period: { organizationId, period } },
      }),
    );
    return Number(row?.events ?? 0n);
  }

  /**
   * Counts `count` more events toward this month, or refuses with 429 when the plan's allowance
   * would be exceeded. A batch is accepted whole or not at all.
   */
  async reserveEvents(organizationId: string, count: number): Promise<void> {
    const plan = await this.planOf(organizationId);
    const allowance = plans[plan].eventsPerMonth;
    if (!Number.isFinite(allowance)) return;
    const period = periodOf(new Date());
    const key = `usage:${organizationId}:${period}`;
    // Fill from the database the first time this month, without overwriting a live count.
    if ((await this.redis.exists(key)) === 0) {
      const stored = await this.storedThisMonth(organizationId, period);
      await this.redis.set(key, stored, "EX", counterSeconds, "NX");
    }
    const total = await this.redis.incrby(key, count);
    if (total > allowance) {
      await this.redis.decrby(key, count);
      throw new HttpException(
        {
          message: `This workspace has reached the ${plans[plan].label} plan's limit of ${allowance.toLocaleString("en")} events this month. Upgrade the plan, or wait until next month.`,
          limit: allowance,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /**
   * Refuses to add one more integration, member or channel when the plan is full. The message
   * says what to do, because it is shown to the person.
   */
  async assertCanAdd(
    organizationId: string,
    what: "integrations" | "members" | "notificationChannels",
  ): Promise<void> {
    const plan = await this.planOf(organizationId);
    const limit = plans[plan][what];
    if (!Number.isFinite(limit)) return;
    const current = await this.prisma.withOrganization(organizationId, async (transaction) => {
      if (what === "integrations") return transaction.integration.count();
      if (what === "notificationChannels") return transaction.notificationChannel.count();
      return (
        (await transaction.membership.count()) +
        (await transaction.organizationInvite.count({
          where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        }))
      );
    });
    if (!withinLimit(limit, current)) {
      const names = { integrations: "integrations", members: "members and open invitations", notificationChannels: "notification channels" };
      throw new ForbiddenException(
        `The ${plans[plan].label} plan includes up to ${limit} ${names[what]}. Upgrade the plan to add more.`,
      );
    }
  }
}
