import { Global, Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { BillingController } from "./billing.controller";
import { BillingService } from "./billing.service";
import { UsageService } from "./usage.service";

@Global()
@Module({
  imports: [AuthModule],
  controllers: [BillingController],
  providers: [BillingService, UsageService],
  exports: [UsageService],
})
export class BillingModule {}
