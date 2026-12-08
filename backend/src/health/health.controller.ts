import { Controller, Get } from "@nestjs/common";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { HealthService } from "./health.service";

@ApiTags("health")
@Controller("health")
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: "Check API process health" })
  @ApiResponse({ status: 200, description: "The API process is running." })
  check() {
    return this.healthService.check();
  }

  @Get("ready")
  @ApiOperation({ summary: "Check API and database readiness" })
  @ApiResponse({ status: 200, description: "The API and database are ready." })
  @ApiResponse({ status: 503, description: "A required dependency is unavailable." })
  readiness() {
    return this.healthService.readiness();
  }
}
