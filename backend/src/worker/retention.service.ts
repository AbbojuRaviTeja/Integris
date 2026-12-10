import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../database/prisma.service";

const hourMs = 60 * 60 * 1000;
/** Small enough that no delete holds locks for long. */
const rowsPerDelete = 5000;

/**
 * Deletes events older than EVENT_RETENTION_DAYS, once an hour. Off unless that is set,
 * because deleting cannot be undone.
 */
@Injectable()
export class RetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RetentionService.name);
  private readonly days: number;
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.days = Number(config.get("EVENT_RETENTION_DAYS", 0) || 0);
    if (!Number.isInteger(this.days) || this.days < 0) {
      throw new Error("EVENT_RETENTION_DAYS must be zero or a positive integer.");
    }
  }

  onModuleInit() {
    if (!this.days) return;
    this.logger.log(`Events are kept for ${this.days} days.`);
    this.timer = setInterval(() => void this.run(), hourMs);
    void this.run();
  }

  onModuleDestroy() {
    this.stopped = true;
    clearInterval(this.timer);
  }

  /** Returns how many events were deleted. */
  async run(): Promise<number> {
    if (!this.days) return 0;
    const olderThan = new Date(Date.now() - this.days * 24 * hourMs);
    let total = 0;
    try {
      let deleted: number;
      do {
        const [row] = await this.prisma.$queryRaw<{ deleted: number }[]>`
          SELECT delete_old_events(${olderThan}, ${rowsPerDelete}::int) AS deleted`;
        deleted = row?.deleted ?? 0;
        total += deleted;
      } while (deleted === rowsPerDelete && !this.stopped);
      if (total) this.logger.log(`Deleted ${total} old events.`);
    } catch (error) {
      this.logger.warn(`Could not delete old events: ${String(error)}`);
    }
    return total;
  }
}
