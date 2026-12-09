import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ApiKeysController } from "./api-keys.controller";
import { ApiKeysService } from "./api-keys.service";
import { WorkspaceController } from "./workspace.controller";
import { WorkspaceService } from "./workspace.service";

@Module({
  imports: [AuthModule],
  controllers: [WorkspaceController, ApiKeysController],
  providers: [WorkspaceService, ApiKeysService],
  exports: [WorkspaceService, ApiKeysService],
})
export class WorkspaceModule {}
