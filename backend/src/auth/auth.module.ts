import { Module } from "@nestjs/common";
import { AccountSecurityService } from "./account-security.service";
import { MailModule } from "../mail/mail.module";
import { AuthController } from "./auth.controller";
import { AuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { LoginThrottleService } from "./login-throttle.service";
import { TwoFactorController } from "./two-factor.controller";
import { TwoFactorService } from "./two-factor.service";

@Module({
  imports: [MailModule],
  controllers: [AuthController, TwoFactorController],
  providers: [AuthService, AccountSecurityService, AuthGuard, LoginThrottleService, TwoFactorService],
  exports: [AuthGuard, AuthService, AccountSecurityService],
})
export class AuthModule {}
