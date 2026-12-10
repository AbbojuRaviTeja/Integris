import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { analyticsEnabled, type AnalyticsEvent } from "../analytics/analytics-event";
import { ClickHouseService } from "../analytics/clickhouse.service";
import { PrismaService } from "../database/prisma.service";

/** ClickHouse prefers a few large inserts to many small ones. */
const batchSize = 5000;
const intervalMs = 2000;

/** Copies new events to ClickHouse in batches. */
@Injectable()
export class AnalyticsExporter implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AnalyticsExporter.name);
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clickhouse: ClickHouseService,
  ) {}

  onApplicationBootstrap() {
    if (analyticsEnabled()) this.scheduleNext(0);
  }

  onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private scheduleNext(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.exportBatch().then(
        (copied) => this.scheduleNext(copied === batchSize ? 0 : intervalMs),
        (error) => {
          // The events wait in PostgreSQL until ClickHouse is back.
          this.logger.warn(`Could not copy events to ClickHouse; will retry: ${String(error)}`);
          this.scheduleNext(10_000);
        },
      );
    }, delayMs);
  }

  private exportBatch(): Promise<number> {
    return this.prisma.$transaction(
      async (transaction) => {
        await transaction.$queryRaw`SELECT set_config('app.outbox_relay', 'on', true)`;
        const [lock] = await transaction.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_xact_lock(hashtextextended('integris:analytics', 0)) AS locked
        `;
        if (!lock?.locked) return 0;
        const waiting = await transaction.analyticsOutbox.findMany({
          orderBy: { id: "asc" },
          take: batchSize,
        });
        if (waiting.length === 0) return 0;
        await this.clickhouse.insertEvents(
          waiting.map((row) => row.event as unknown as AnalyticsEvent),
        );
        // Only now: if the insert failed, the rows are still here.
        await transaction.analyticsOutbox.deleteMany({
          where: { id: { in: waiting.map((row) => row.id) } },
        });
        return waiting.length;
      },
      { maxWait: 5000, timeout: 30_000 },
    );
  }
}
