import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { AuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { LoginThrottleService } from "./login-throttle.service";
import { TwoFactorController } from "./two-factor.controller";
import { TwoFactorService } from "./two-factor.service";

@Module({
  controllers: [AuthController, TwoFactorController],
  providers: [AuthService, AuthGuard, LoginThrottleService, TwoFactorService],
  exports: [AuthGuard, AuthService],
})
export class AuthModule {}
