import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ApiKeyGuard } from "../events/api-key.guard";
import { IntegrationApiController } from "./integration-api.controller";
import { IntegrationsController, SchemaHistoryController } from "./integrations.controller";
import { IntegrationsService } from "./integrations.service";

@Module({
  imports: [AuthModule],
  controllers: [IntegrationsController, SchemaHistoryController, IntegrationApiController],
  providers: [IntegrationsService, ApiKeyGuard],
  exports: [IntegrationsService],
})
export class IntegrationsModule {}
