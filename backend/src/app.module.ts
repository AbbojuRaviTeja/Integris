import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { PrismaModule } from "./database/prisma.module";
import { AuthModule } from "./auth/auth.module";
import { DashboardModule } from "./dashboard/dashboard.module";
import { HealthModule } from "./health/health.module";
import { IntegrationsModule } from "./integrations/integrations.module";
import { IncidentsModule } from "./incidents/incidents.module";
import { WorkspaceModule } from "./workspace/workspace.module";
import { EventsModule } from "./events/events.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ["../.env", ".env"] }),
    PrismaModule,
    AuthModule,
    DashboardModule,
    IntegrationsModule,
    IncidentsModule,
    WorkspaceModule,
    EventsModule,
    HealthModule,
  ],
})
export class AppModule {}
