import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import {
  CreateIntegrationDto,
  IntegrationEndpointDto,
  IntegrationListQueryDto,
  UpdateIntegrationDto,
  UpdateIntegrationEndpointDto,
} from "./integrations.dto";
import { IntegrationsService } from "./integrations.service";
import { integrationProviders } from "./providers";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("integrations")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller("integrations")
export class IntegrationsController {
  constructor(private readonly integrationsService: IntegrationsService) {}

  @Get()
  @ApiOperation({ summary: "List integrations in the authenticated organization" })
  list(@Req() request: AuthenticatedRequest, @Query() query: IntegrationListQueryDto) {
    return this.integrationsService.list(request.auth, query.environment);
  }

  // Declared before ":integrationId" so "providers" is not read as an ID.
  @Get("providers")
  @ApiOperation({ summary: "List the supported integration providers" })
  providers() {
    return integrationProviders;
  }

  @Post()
  @ApiOperation({ summary: "Create an integration" })
  @ApiResponse({
    status: 201,
    description: "Integration created with its initial configuration version.",
  })
  create(@Req() request: AuthenticatedRequest, @Body() body: CreateIntegrationDto) {
    return this.integrationsService.create(request.auth, body);
  }

  @Get(":integrationId")
  @ApiOperation({ summary: "Read an integration and its configured endpoints" })
  get(@Req() request: AuthenticatedRequest, @Param("integrationId") integrationId: string) {
    return this.integrationsService.get(request.auth, integrationId);
  }

  @Patch(":integrationId")
  @ApiOperation({ summary: "Update integration configuration" })
  update(
    @Req() request: AuthenticatedRequest,
    @Param("integrationId") integrationId: string,
    @Body() body: UpdateIntegrationDto,
  ) {
    return this.integrationsService.update(request.auth, integrationId, body);
  }

  @Delete(":integrationId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Delete an integration and its dependent records" })
  async remove(
    @Req() request: AuthenticatedRequest,
    @Param("integrationId") integrationId: string,
  ): Promise<void> {
    await this.integrationsService.remove(request.auth, integrationId);
  }

  @Post(":integrationId/endpoints")
  @ApiOperation({ summary: "Add a monitored endpoint definition" })
  addEndpoint(
    @Req() request: AuthenticatedRequest,
    @Param("integrationId") integrationId: string,
    @Body() body: IntegrationEndpointDto,
  ) {
    return this.integrationsService.addEndpoint(request.auth, integrationId, body);
  }

  @Patch(":integrationId/endpoints/:endpointId")
  @ApiOperation({ summary: "Update a monitored endpoint definition" })
  updateEndpoint(
    @Req() request: AuthenticatedRequest,
    @Param("integrationId") integrationId: string,
    @Param("endpointId") endpointId: string,
    @Body() body: UpdateIntegrationEndpointDto,
  ) {
    return this.integrationsService.updateEndpoint(request.auth, integrationId, endpointId, body);
  }

  @Delete(":integrationId/endpoints/:endpointId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Delete a monitored endpoint definition" })
  async removeEndpoint(
    @Req() request: AuthenticatedRequest,
    @Param("integrationId") integrationId: string,
    @Param("endpointId") endpointId: string,
  ): Promise<void> {
    await this.integrationsService.removeEndpoint(request.auth, integrationId, endpointId);
  }
}

@ApiTags("schema-history")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller("schema-history")
export class SchemaHistoryController {
  constructor(private readonly integrationsService: IntegrationsService) {}

  @Get()
  @ApiOperation({ summary: "List versioned integration configuration snapshots" })
  list(@Req() request: AuthenticatedRequest, @Query("integrationId") integrationId?: string) {
    return this.integrationsService.listSchemaHistory(request.auth, integrationId);
  }
}
