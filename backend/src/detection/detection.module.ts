import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DetectionController } from "./detection.controller";
import { DetectionService } from "./detection.service";

@Module({
  imports: [AuthModule],
  controllers: [DetectionController],
  providers: [DetectionService],
})
export class DetectionModule {}
