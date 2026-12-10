import { Module } from "@nestjs/common";
import { ApiKeyGuard } from "./api-key.guard";
import { EventIngestionService } from "./event-ingestion.service";
import { EventsController } from "./events.controller";

@Module({
  controllers: [EventsController],
  providers: [ApiKeyGuard, EventIngestionService],
})
export class EventsModule {}
