import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import type { AuthenticatedUser } from "../auth/auth.types";
import { PrismaService } from "../database/prisma.service";
import { organizationAdministrators, requireRoles } from "../common/authorization";
import type { CreateApiKeyDto } from "./workspace.dto";

@Injectable()
export class ApiKeysService {
  constructor(private readonly prisma: PrismaService) {}

  async list(auth: AuthenticatedUser) {
    requireRoles(auth, organizationAdministrators);
    return this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.apiKey.findMany({
        where: { organizationId: auth.organizationId },
        select: {
          id: true,
          name: true,
          prefix: true,
          scopes: true,
          createdAt: true,
          expiresAt: true,
          revokedAt: true,
          lastUsedAt: true,
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      }),
    );
  }

  async create(auth: AuthenticatedUser, input: CreateApiKeyDto) {
    requireRoles(auth, organizationAdministrators);
    const rawKey = `integris_live_${randomBytes(32).toString("base64url")}`;
    const keyHash = createHash("sha256").update(rawKey).digest("hex");
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null;
    const record = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.apiKey.create({
        data: {
          organizationId: auth.organizationId,
          name: input.name.trim(),
          keyHash,
          prefix: rawKey.slice(0, 24),
          scopes: [...new Set(input.scopes)],
          expiresAt,
        },
        select: {
          id: true,
          name: true,
          prefix: true,
          scopes: true,
          createdAt: true,
          expiresAt: true,
          revokedAt: true,
          lastUsedAt: true,
        },
      }),
    );
    return { ...record, key: rawKey };
  }

  async revoke(auth: AuthenticatedUser, keyId: string): Promise<void> {
    requireRoles(auth, organizationAdministrators);
    const result = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.apiKey.updateMany({
        where: {
          id: keyId,
          organizationId: auth.organizationId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      }),
    );
    if (result.count === 0) {
      const exists = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
        transaction.apiKey.findUnique({ where: { id: keyId }, select: { id: true } }),
      );
      if (!exists) {
        throw new NotFoundException("Active API key not found.");
      }
      throw new ConflictException("API key has already been revoked.");
    }
  }
}
