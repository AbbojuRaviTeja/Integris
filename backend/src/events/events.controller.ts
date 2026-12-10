import { Body, Controller, HttpCode, HttpStatus, Post, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ApiKeyGuard } from "./api-key.guard";
import { RequireApiKeyScopes } from "./api-key-scopes.decorator";
import { EventIngestionService } from "./event-ingestion.service";
import { IngestEventsDto } from "./events.dto";
import type { ApiKeyPrincipal } from "./events.types";

type ApiKeyRequest = Request & { apiKey: ApiKeyPrincipal };

@ApiTags("events")
@ApiBearerAuth()
@UseGuards(ApiKeyGuard)
@Controller("events")
export class EventsController {
  constructor(private readonly ingestion: EventIngestionService) {}

  @Post("ingest")
  @RequireApiKeyScopes("events:write")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: "Queue up to 100 integration events for processing" })
  @ApiResponse({ status: 202, description: "Number of events queued." })
  @ApiResponse({ status: 429, description: "The API key exceeded its events-per-minute limit." })
  ingest(@Req() request: ApiKeyRequest, @Body() body: IngestEventsDto) {
    return this.ingestion.accept(request.apiKey, body.events);
  }
}
