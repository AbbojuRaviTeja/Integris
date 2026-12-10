import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { PrismaModule } from "../database/prisma.module";
import { EventsService } from "../events/events.service";
import { DeadLetterService } from "./dead-letter.service";
import { EventProcessor } from "./event.processor";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ["../.env", ".env"] }),
    PrismaModule,
  ],
  providers: [EventsService, DeadLetterService, EventProcessor],
})
export class WorkerModule {}
