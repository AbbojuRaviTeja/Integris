import { Controller, Get, Query, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ApiKeyGuard } from "../events/api-key.guard";
import { RequireApiKeyScopes } from "../events/api-key-scopes.decorator";
import type { ApiKeyPrincipal } from "../events/events.types";
import { IntegrationListQueryDto } from "./integrations.dto";
import { IntegrationsService } from "./integrations.service";

type ApiKeyRequest = Request & { apiKey: ApiKeyPrincipal };

@ApiTags("integrations")
@ApiBearerAuth()
@UseGuards(ApiKeyGuard)
@Controller("api/integrations")
export class IntegrationApiController {
  constructor(private readonly integrationsService: IntegrationsService) {}

  @Get()
  @RequireApiKeyScopes("integrations:read")
  @ApiOperation({ summary: "List integrations using an integrations:read API key" })
  list(@Req() request: ApiKeyRequest, @Query() query: IntegrationListQueryDto) {
    return this.integrationsService.listForOrganization(
      request.apiKey.organizationId,
      query.environment,
    );
  }
}
