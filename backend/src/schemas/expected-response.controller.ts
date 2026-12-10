import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { ExpectedResponseDto } from "./expected-response.dto";
import { ResponseSchemasService } from "./response-schemas.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("response schemas")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller("integrations/:integrationId/expected-response")
export class ExpectedResponseController {
  constructor(private readonly schemas: ResponseSchemasService) {}

  @Put()
  @ApiOperation({ summary: "Say what an operation's response should look like" })
  @ApiResponse({ status: 400, description: "The example cannot be used; the message says why." })
  set(
    @Req() request: AuthenticatedRequest,
    @Param("integrationId", ParseUUIDPipe) integrationId: string,
    @Body() body: ExpectedResponseDto,
  ) {
    return this.schemas.setExpected(request.auth, integrationId, body);
  }

  @Delete(":versionId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Go back to learning the response from what is observed" })
  async remove(
    @Req() request: AuthenticatedRequest,
    @Param("integrationId", ParseUUIDPipe) integrationId: string,
    @Param("versionId", ParseUUIDPipe) versionId: string,
  ) {
    await this.schemas.stopExpecting(request.auth, integrationId, versionId);
  }
}
