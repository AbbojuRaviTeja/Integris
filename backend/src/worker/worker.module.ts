import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { PrismaModule } from "../database/prisma.module";
import { CacheModule } from "../cache/cache.module";
import { KafkaModule } from "../kafka/kafka.module";
import { BatchConsumer } from "./batch-consumer.service";
import { OutboxRelay } from "./outbox-relay.service";
import { AnalyticsExporter } from "./analytics-exporter.service";
import { ClickHouseService } from "../analytics/clickhouse.service";
import { EventsService } from "../events/events.service";
import { DeadLetterService } from "./dead-letter.service";
import { EventProcessor } from "./event.processor";
import { MailModule } from "../mail/mail.module";
import { NotificationDispatcher } from "./notification-dispatcher.service";
import { RetentionService } from "./retention.service";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ["../.env", ".env"] }),
    PrismaModule,
    CacheModule,
    KafkaModule,
    MailModule,
  ],
  providers: [
    EventsService,
    DeadLetterService,
    EventProcessor,
    BatchConsumer,
    OutboxRelay,
    ClickHouseService,
    AnalyticsExporter,
    RetentionService,
    NotificationDispatcher,
  ],
})
export class WorkerModule {}
