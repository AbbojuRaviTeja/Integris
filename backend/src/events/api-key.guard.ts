import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { createHash } from "node:crypto";
import { PrismaService } from "../database/prisma.service";
import { apiKeyScopesMetadata } from "./api-key-scopes.decorator";
import type { ApiKeyPrincipal } from "./events.types";

/** How exact an API key's "last used" time is. */
const lastUsedPrecisionMs = 60_000;

type ApiKeyRequest = Request & { apiKey?: ApiKeyPrincipal };

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ApiKeyRequest>();
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith("Bearer ")) {
      throw new UnauthorizedException("An API key is required.");
    }

    const rawKey = authorization.slice(7);
    if (!/^integris_live_[A-Za-z0-9_-]{32,}$/.test(rawKey) || rawKey.length > 256) {
      throw new UnauthorizedException("Invalid API key.");
    }
    const keyHash = createHash("sha256").update(rawKey).digest("hex");
    const key = await this.prisma.withApiKeyHash(keyHash, (transaction) =>
      transaction.apiKey.findUnique({
        where: { keyHash },
        select: {
          id: true,
          organizationId: true,
          integrationId: true,
          scopes: true,
          expiresAt: true,
          revokedAt: true,
          lastUsedAt: true,
        },
      }),
    );
    if (!key || key.revokedAt || (key.expiresAt && key.expiresAt <= new Date())) {
      throw new UnauthorizedException("Invalid or expired API key.");
    }
    const requiredScopes =
      this.reflector.getAllAndOverride<string[]>(apiKeyScopesMetadata, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    if (!requiredScopes.every((scope) => key.scopes.includes(scope))) {
      throw new ForbiddenException("The API key does not have the required scope.");
    }

    // Writing this on every request would make all of them wait their turn on one row.
    if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() >= lastUsedPrecisionMs) {
      await this.prisma.withOrganization(key.organizationId, (transaction) =>
        transaction.apiKey.updateMany({
          where: { id: key.id, revokedAt: null },
          data: { lastUsedAt: new Date() },
        }),
      );
    }
    request.apiKey = {
      id: key.id,
      organizationId: key.organizationId,
      integrationId: key.integrationId,
      scopes: key.scopes,
    };
    return true;
  }
}
