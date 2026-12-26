import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuditService } from "../audit/audit.service";
import { AuthGuard } from "./auth.guard";
import type { AuthenticatedUser } from "./auth.types";
import { TwoFactorDisableDto, TwoFactorEnableDto, TwoFactorSetupDto } from "./auth.dto";
import { TwoFactorService } from "./two-factor.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("two-factor")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller("auth/two-factor")
export class TwoFactorController {
  constructor(
    private readonly twoFactor: TwoFactorService,
    private readonly audit: AuditService,
  ) {}

  private record(request: AuthenticatedRequest, action: string) {
    return this.audit.record({
      organizationId: request.auth.organizationId,
      actorId: request.auth.userId,
      action,
      resourceType: "user",
      resourceId: request.auth.userId,
    });
  }

  @Get()
  @ApiOperation({ summary: "Whether two-step verification is on" })
  status(@Req() request: AuthenticatedRequest) {
    return this.twoFactor.status(request.auth.userId);
  }

  @Post("setup")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Create a secret to add to an authenticator app" })
  setup(@Req() request: AuthenticatedRequest, @Body() body: TwoFactorSetupDto) {
    return this.twoFactor.setup(request.auth.userId, body.password);
  }

  @Post("enable")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Turn on two-step verification and receive recovery codes" })
  async enable(@Req() request: AuthenticatedRequest, @Body() body: TwoFactorEnableDto) {
    const result = await this.twoFactor.enable(request.auth.userId, body.code);
    await this.record(request, "two_factor.enabled");
    return result;
  }

  @Post("disable")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Turn off two-step verification" })
  async disable(
    @Req() request: AuthenticatedRequest,
    @Body() body: TwoFactorDisableDto,
  ): Promise<void> {
    await this.twoFactor.disable(request.auth.userId, body.password, body.code);
    await this.record(request, "two_factor.disabled");
  }
}
