import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { AuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { LoginThrottleService } from "./login-throttle.service";

@Module({
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, LoginThrottleService],
  exports: [AuthGuard, AuthService],
})
export class AuthModule {}
