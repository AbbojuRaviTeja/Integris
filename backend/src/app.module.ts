import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { PrismaModule } from "./database/prisma.module";
import { CacheModule } from "./cache/cache.module";
import { KafkaModule } from "./kafka/kafka.module";
import { AnalyticsModule } from "./analytics/analytics.module";
import { AuthModule } from "./auth/auth.module";
import { DashboardModule } from "./dashboard/dashboard.module";
import { HealthModule } from "./health/health.module";
import { IntegrationsModule } from "./integrations/integrations.module";
import { IncidentsModule } from "./incidents/incidents.module";
import { WorkspaceModule } from "./workspace/workspace.module";
import { EventsModule } from "./events/events.module";
import { DetectionModule } from "./detection/detection.module";
import { ResponseSchemasModule } from "./schemas/response-schemas.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ["../.env", ".env"] }),
    PrismaModule,
    CacheModule,
    KafkaModule,
    AuthModule,
    DashboardModule,
    IntegrationsModule,
    IncidentsModule,
    WorkspaceModule,
    EventsModule,
    ResponseSchemasModule,
    DetectionModule,
    AnalyticsModule,
    HealthModule,
  ],
})
export class AppModule {}
