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

  @Get("pipeline")
  @ApiOperation({ summary: "Check how events are carried and whether consumers keep up" })
  @ApiResponse({ status: 200, description: "The pipeline and, with Kafka, its consumer lag." })
  @ApiResponse({ status: 503, description: "Kafka is switched on but unreachable." })
  pipeline() {
    return this.healthService.pipeline();
  }

  @Get("ready")
  @ApiOperation({ summary: "Check API and database readiness" })
  @ApiResponse({ status: 200, description: "The API and database are ready." })
  @ApiResponse({ status: 503, description: "A required dependency is unavailable." })
  readiness() {
    return this.healthService.readiness();
  }
}
