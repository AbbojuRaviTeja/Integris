import { ArgumentsHost, Catch, Logger, ServiceUnavailableException } from "@nestjs/common";
import { BaseExceptionFilter } from "@nestjs/core";
import { Prisma } from "../generated/prisma/client";

/** Prisma codes for "no database connection became free in time". */
const busyCodes = new Set(["P2024", "P2028"]);

/**
 * When every database connection is in use, tell the caller to retry (503) instead of
 * reporting a server fault (500).
 */
@Catch()
export class DatabaseBusyFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(DatabaseBusyFilter.name);

  override catch(exception: unknown, host: ArgumentsHost): void {
    if (
      exception instanceof Prisma.PrismaClientKnownRequestError &&
      busyCodes.has(exception.code)
    ) {
      this.logger.warn(`Database busy (${exception.code}): asked the caller to retry.`);
      super.catch(new ServiceUnavailableException("The service is busy. Retry shortly."), host);
      return;
    }
    super.catch(exception, host);
  }
}
