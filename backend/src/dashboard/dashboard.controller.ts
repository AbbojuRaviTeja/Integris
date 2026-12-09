import { Controller, Get, Query, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { DashboardQueryDto } from "./dashboard.dto";
import { DashboardService } from "./dashboard.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("dashboard")
@Controller("dashboard")
@UseGuards(AuthGuard)
@ApiBearerAuth()
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get("summary")
  @ApiOperation({ summary: "Return tenant-scoped dashboard metrics and activity" })
  @ApiQuery({
    name: "environment",
    required: false,
    enum: ["DEVELOPMENT", "STAGING", "PRODUCTION"],
  })
  @ApiQuery({ name: "range", required: false, enum: ["24h", "7d", "30d"] })
  @ApiResponse({
    status: 200,
    description: "Dashboard summary for the authenticated organization.",
  })
  @ApiResponse({ status: 401, description: "Authentication is required." })
  getSummary(@Req() request: AuthenticatedRequest, @Query() query: DashboardQueryDto) {
    return this.dashboardService.getSummary(request.auth, query);
  }
}
