import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { RateLimit } from "../security/rate-limit.guard";
import { CreateChannelDto, UpdateChannelDto } from "./notifications.dto";
import { NotificationsService } from "./notifications.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("notifications")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get("notification-channels")
  @ApiOperation({ summary: "Where incident notifications are sent" })
  list(@Req() request: AuthenticatedRequest) {
    return this.notifications.list(request.auth);
  }

  @Post("notification-channels")
  @ApiOperation({ summary: "Add a Slack, email or webhook channel (owners and admins)" })
  create(@Req() request: AuthenticatedRequest, @Body() body: CreateChannelDto) {
    return this.notifications.create(request.auth, body);
  }

  @Patch("notification-channels/:id")
  @ApiOperation({ summary: "Rename, switch on or off, or change what a channel receives" })
  update(
    @Req() request: AuthenticatedRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: UpdateChannelDto,
  ) {
    return this.notifications.update(request.auth, id, body);
  }

  @Delete("notification-channels/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Remove a channel" })
  remove(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    return this.notifications.remove(request.auth, id);
  }

  @Post("notification-channels/:id/test")
  @HttpCode(HttpStatus.OK)
  @RateLimit("sensitive")
  @ApiOperation({ summary: "Send a sample notification now" })
  test(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    return this.notifications.test(request.auth, id);
  }

  @Get("notification-deliveries")
  @ApiOperation({ summary: "What was sent, and what failed" })
  deliveries(@Req() request: AuthenticatedRequest, @Query("limit") limit?: string) {
    return this.notifications.deliveries(request.auth, Number(limit) || 50);
  }
}
