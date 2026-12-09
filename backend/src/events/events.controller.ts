import { Body, Controller, Post, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ApiKeyGuard } from "./api-key.guard";
import { RequireApiKeyScopes } from "./api-key-scopes.decorator";
import { IngestEventsDto } from "./events.dto";
import { EventsService } from "./events.service";
import type { ApiKeyPrincipal } from "./events.types";

type ApiKeyRequest = Request & { apiKey: ApiKeyPrincipal };

@ApiTags("events")
@ApiBearerAuth()
@UseGuards(ApiKeyGuard)
@Controller("events")
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Post("ingest")
  @RequireApiKeyScopes("events:write")
  @ApiOperation({ summary: "Ingest up to 100 integration events idempotently" })
  @ApiResponse({
    status: 201,
    description: "Accepted event count, duplicate count, and affected incident IDs.",
  })
  ingest(@Req() request: ApiKeyRequest, @Body() body: IngestEventsDto) {
    return this.eventsService.ingest(request.apiKey, body.events);
  }
}
