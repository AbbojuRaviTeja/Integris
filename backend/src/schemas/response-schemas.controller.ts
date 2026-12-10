import { Controller, Get, Param, ParseUUIDPipe, Query, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { ResponseSchemasService } from "./response-schemas.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("response schemas")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller("response-schemas")
export class ResponseSchemasController {
  constructor(private readonly schemas: ResponseSchemasService) {}

  @Get()
  @ApiOperation({ summary: "List the response shapes observed for each endpoint, by version" })
  list(@Req() request: AuthenticatedRequest) {
    return this.schemas.list(request.auth);
  }

  @Get("compare")
  @ApiOperation({ summary: "Compare any two versions" })
  compare(
    @Req() request: AuthenticatedRequest,
    @Query("from", ParseUUIDPipe) from: string,
    @Query("to", ParseUUIDPipe) to: string,
  ) {
    return this.schemas.compare(request.auth, from, to);
  }

  @Get(":versionId")
  @ApiOperation({ summary: "Read one version, including its JSON Schema" })
  get(@Req() request: AuthenticatedRequest, @Param("versionId", ParseUUIDPipe) versionId: string) {
    return this.schemas.get(request.auth, versionId);
  }
}
