import { Body, Controller, Get, Param, Patch, Query, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { IncidentListQueryDto, UpdateIncidentStatusDto } from "./incidents.dto";
import { IncidentsService } from "./incidents.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("incidents")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller("incidents")
export class IncidentsController {
  constructor(private readonly incidentsService: IncidentsService) {}

  @Get()
  @ApiOperation({ summary: "List incidents in the authenticated organization" })
  list(@Req() request: AuthenticatedRequest, @Query() query: IncidentListQueryDto) {
    return this.incidentsService.list(request.auth, query);
  }

  @Get(":incidentId")
  @ApiOperation({ summary: "Read incident details, event samples, and lifecycle history" })
  get(@Req() request: AuthenticatedRequest, @Param("incidentId") incidentId: string) {
    return this.incidentsService.get(request.auth, incidentId);
  }

  @Patch(":incidentId")
  @ApiOperation({ summary: "Update incident lifecycle status" })
  updateStatus(
    @Req() request: AuthenticatedRequest,
    @Param("incidentId") incidentId: string,
    @Body() body: UpdateIncidentStatusDto,
  ) {
    return this.incidentsService.updateStatus(request.auth, incidentId, body);
  }
}
