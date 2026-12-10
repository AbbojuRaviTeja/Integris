import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { KafkaService } from "../kafka/kafka.service";
import { usingKafka } from "../kafka/topics";

const intervalMs = 500;
const batchSize = 100;

/** Publishes the messages waiting in the outbox table, oldest first. */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelay.name);
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly kafka: KafkaService,
  ) {}

  onApplicationBootstrap() {
    if (usingKafka()) this.scheduleNext(0);
  }

  onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private scheduleNext(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.publishWaiting().then(
        (published) => this.scheduleNext(published === batchSize ? 0 : intervalMs),
        (error) => {
          this.logger.warn(`Could not publish; will retry: ${String(error)}`);
          this.scheduleNext(5000);
        },
      );
    }, delayMs);
  }

  /**
   * Messages are deleted only after Kafka has them. If this process dies in between, they
   * are sent again, so readers must expect an occasional repeat.
   */
  private publishWaiting(): Promise<number> {
    return this.prisma.$transaction(
      async (transaction) => {
        await transaction.$queryRaw`SELECT set_config('app.outbox_relay', 'on', true)`;
        // With several workers, only one publishes at a time, which keeps the order.
        const [lock] = await transaction.$queryRaw<Array<{ locked: boolean }>>`
          SELECT pg_try_advisory_xact_lock(hashtextextended('integris:outbox', 0)) AS locked
        `;
        if (!lock?.locked) return 0;
        const waiting = await transaction.outboxMessage.findMany({
          orderBy: { id: "asc" },
          take: batchSize,
        });
        if (waiting.length === 0) return 0;
        for (const message of waiting) {
          await this.kafka.publish(message.topic, [
            {
              key: message.key,
              value: JSON.stringify(message.payload),
              // Lets a reader recognise a repeat.
              headers: { messageId: String(message.id) },
            },
          ]);
        }
        await transaction.outboxMessage.deleteMany({
          where: { id: { in: waiting.map((message) => message.id) } },
        });
        return waiting.length;
      },
      { maxWait: 5000, timeout: 30_000 },
    );
  }
}
