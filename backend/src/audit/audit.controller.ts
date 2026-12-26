import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { organizationAdministrators, requireRoles } from "../common/authorization";
import { AuditService } from "./audit.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("audit")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller("audit-logs")
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @ApiOperation({ summary: "Who did what in this workspace, newest first (owners and admins)" })
  list(
    @Req() request: AuthenticatedRequest,
    @Query("before") before?: string,
    @Query("limit") limit?: string,
  ) {
    requireRoles(request.auth, organizationAdministrators);
    const beforeDate = before ? new Date(before) : undefined;
    if (beforeDate && Number.isNaN(beforeDate.getTime())) {
      throw new BadRequestException("before must be a date and time.");
    }
    const count = limit === undefined ? 50 : Number(limit);
    if (!Number.isInteger(count) || count < 1 || count > 200) {
      throw new BadRequestException("limit must be a whole number from 1 to 200.");
    }
    return this.audit.list(request.auth.organizationId, {
      ...(beforeDate ? { before: beforeDate } : {}),
      limit: count,
    });
  }
}
