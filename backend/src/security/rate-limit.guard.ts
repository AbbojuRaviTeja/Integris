import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request, Response } from "express";
import {
  rateLimitPolicies,
  RateLimitService,
  type RateLimitPolicy,
} from "./rate-limit.service";

const policyKey = "integris:rate-limit-policy";

/** Applies a stricter limit than the general one to a route. */
export const RateLimit = (policy: keyof typeof rateLimitPolicies) =>
  SetMetadata(policyKey, rateLimitPolicies[policy]);

// Health checks must always answer, and event ingestion has its own limit per API key.
const exempt = [/\/health(\/|$)/, /\/events\/ingest$/];

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly limits: RateLimitService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    if (exempt.some((pattern) => pattern.test(request.path))) return true;

    const strict = this.reflector.get<RateLimitPolicy | undefined>(policyKey, context.getHandler());
    const address = request.ip ?? "unknown";
    // Every request counts against the general limit; strict routes also count against theirs.
    for (const policy of strict ? [rateLimitPolicies.general, strict] : [rateLimitPolicies.general]) {
      const decision = await this.limits.consume(policy, address);
      if (!decision.allowed) {
        context
          .switchToHttp()
          .getResponse<Response>()
          .setHeader("retry-after", String(decision.retryAfterSeconds));
        throw new HttpException("Too many requests. Try again shortly.", HttpStatus.TOO_MANY_REQUESTS);
      }
    }
    return true;
  }
}
