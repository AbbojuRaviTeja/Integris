import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Post, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsIn, IsString } from "class-validator";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { RateLimit } from "../security/rate-limit.guard";
import { BillingService } from "./billing.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };
type RawBodyRequest = Request & { rawBody?: Buffer };

class CheckoutDto {
  @IsString()
  @IsIn(["STARTER", "GROWTH"])
  plan!: string;
}

@ApiTags("billing")
@Controller("billing")
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get()
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Current plan, what it includes, and how much is used" })
  overview(@Req() request: AuthenticatedRequest) {
    return this.billing.overview(request.auth);
  }

  @Post("checkout")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @RateLimit("sensitive")
  @ApiOperation({ summary: "Start paying for a plan (owner only). Returns the Stripe page to open." })
  checkout(@Req() request: AuthenticatedRequest, @Body() body: CheckoutDto) {
    return this.billing.checkout(request.auth, body.plan);
  }

  @Post("portal")
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @RateLimit("sensitive")
  @ApiOperation({ summary: "Open Stripe's page for cards, invoices and cancelling (owner only)" })
  portal(@Req() request: AuthenticatedRequest) {
    return this.billing.portal(request.auth);
  }

  /** Called by Stripe, not by browsers. It is trusted only after its signature is checked. */
  @Post("webhook")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Receives Stripe's messages (signature checked, repeats ignored)" })
  async webhook(@Req() request: RawBodyRequest, @Headers("stripe-signature") signature?: string) {
    const result = await this.billing.handleWebhook(request.rawBody, signature);
    return { received: true, result };
  }
}
