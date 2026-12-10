import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { DetectionSettingsDto } from "./detection.dto";
import { DetectionService } from "./detection.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("detection")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller("integrations/:integrationId/detection")
export class DetectionController {
  constructor(private readonly detection: DetectionService) {}

  @Get()
  @ApiOperation({ summary: "Read what counts as a problem for an integration" })
  get(
    @Req() request: AuthenticatedRequest,
    @Param("integrationId", ParseUUIDPipe) integrationId: string,
  ) {
    return this.detection.get(request.auth, integrationId);
  }

  @Put()
  @ApiOperation({ summary: "Replace an integration's detection settings" })
  replace(
    @Req() request: AuthenticatedRequest,
    @Param("integrationId", ParseUUIDPipe) integrationId: string,
    @Body() body: DetectionSettingsDto,
  ) {
    return this.detection.replace(request.auth, integrationId, body);
  }
}
