import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { FailedBatchesService } from "./failed-batches.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("failed events")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller("failed-events")
export class FailedBatchesController {
  constructor(private readonly failedBatches: FailedBatchesService) {}

  @Get()
  @ApiOperation({ summary: "List the latest event batches that could not be processed" })
  list(@Req() request: AuthenticatedRequest) {
    return this.failedBatches.list(request.auth);
  }

  @Get(":batchId")
  @ApiOperation({ summary: "Read a failed batch, including its events" })
  get(@Req() request: AuthenticatedRequest, @Param("batchId", ParseUUIDPipe) batchId: string) {
    return this.failedBatches.get(request.auth, batchId);
  }

  @Post(":batchId/replay")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: "Queue a failed batch again" })
  replay(@Req() request: AuthenticatedRequest, @Param("batchId", ParseUUIDPipe) batchId: string) {
    return this.failedBatches.replay(request.auth, batchId);
  }
}
