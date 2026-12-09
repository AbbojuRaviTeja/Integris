import { Module } from "@nestjs/common";
import { ApiKeyGuard } from "./api-key.guard";
import { EventsController } from "./events.controller";
import { EventsService } from "./events.service";

@Module({
  controllers: [EventsController],
  providers: [ApiKeyGuard, EventsService],
})
export class EventsModule {}
