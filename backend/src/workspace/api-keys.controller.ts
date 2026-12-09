import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { CreateApiKeyDto } from "./workspace.dto";
import { ApiKeysService } from "./api-keys.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("api-keys")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller("api-keys")
export class ApiKeysController {
  constructor(private readonly apiKeysService: ApiKeysService) {}

  @Get()
  @ApiOperation({ summary: "List API-key metadata without revealing secrets" })
  list(@Req() request: AuthenticatedRequest) {
    return this.apiKeysService.list(request.auth);
  }

  @Post()
  @ApiOperation({ summary: "Create an API key; the secret is returned only once" })
  create(@Req() request: AuthenticatedRequest, @Body() body: CreateApiKeyDto) {
    return this.apiKeysService.create(request.auth, body);
  }

  @Delete(":keyId")
  @ApiOperation({ summary: "Revoke an API key" })
  async revoke(@Req() request: AuthenticatedRequest, @Param("keyId") keyId: string): Promise<void> {
    await this.apiKeysService.revoke(request.auth, keyId);
  }
}
