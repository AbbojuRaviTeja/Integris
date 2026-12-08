import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";

@Injectable()
export class HealthService {
  constructor(private readonly prisma: PrismaService) {}

  check() {
    return {
      status: "ok",
      service: "integris-api",
      timestamp: new Date().toISOString(),
    };
  }

  async readiness() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch (error) {
      throw new ServiceUnavailableException(
        { status: "error", service: "integris-api", database: "unavailable" },
        { cause: error },
      );
    }

    return {
      status: "ok",
      service: "integris-api",
      database: "ok",
      timestamp: new Date().toISOString(),
    };
  }
}
