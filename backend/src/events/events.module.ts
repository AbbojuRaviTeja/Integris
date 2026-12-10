import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ApiKeyGuard } from "./api-key.guard";
import { EventIngestionService } from "./event-ingestion.service";
import { EventsController } from "./events.controller";
import { FailedBatchesController } from "./failed-batches.controller";
import { FailedBatchesService } from "./failed-batches.service";

@Module({
  imports: [AuthModule],
  controllers: [EventsController, FailedBatchesController],
  providers: [ApiKeyGuard, EventIngestionService, FailedBatchesService],
})
export class EventsModule {}
