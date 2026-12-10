import { Controller, Get, Query, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { AnalyticsQueryDto } from "./analytics.dto";
import { AnalyticsService } from "./analytics.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("analytics")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@ApiResponse({ status: 503, description: "ClickHouse is not configured or unreachable." })
@Controller("analytics")
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get("overview")
  @ApiOperation({ summary: "Totals: requests, error rate, latency percentiles, incidents" })
  overview(@Req() request: AuthenticatedRequest, @Query() query: AnalyticsQueryDto) {
    return this.analytics.overview(request.auth, query);
  }

  @Get("errors")
  @ApiOperation({ summary: "Errors by status code and by type" })
  errors(@Req() request: AuthenticatedRequest, @Query() query: AnalyticsQueryDto) {
    return this.analytics.errors(request.auth, query);
  }

  @Get("latency")
  @ApiOperation({ summary: "p50, p95 and p99 latency over time" })
  latency(@Req() request: AuthenticatedRequest, @Query() query: AnalyticsQueryDto) {
    return this.analytics.latency(request.auth, query);
  }

  @Get("providers")
  @ApiOperation({ summary: "Reliability of each provider" })
  providers(@Req() request: AuthenticatedRequest, @Query() query: AnalyticsQueryDto) {
    return this.analytics.providers(request.auth, query);
  }

  @Get("endpoints")
  @ApiOperation({ summary: "Reliability of each operation, worst first" })
  endpoints(@Req() request: AuthenticatedRequest, @Query() query: AnalyticsQueryDto) {
    return this.analytics.endpoints(request.auth, query);
  }

  @Get("request-volume")
  @ApiOperation({ summary: "Requests, failures and requests per minute over time" })
  requestVolume(@Req() request: AuthenticatedRequest, @Query() query: AnalyticsQueryDto) {
    return this.analytics.requestVolume(request.auth, query);
  }
}
