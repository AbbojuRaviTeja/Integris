import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { AuditService } from "../audit/audit.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { PrismaService } from "../database/prisma.service";
import { organizationAdministrators, requireRoles } from "../common/authorization";
import type { CreateApiKeyDto } from "./workspace.dto";

const rotationGracePeriodMs = 24 * 60 * 60 * 1000;

const apiKeyFields = {
  id: true,
  name: true,
  prefix: true,
  scopes: true,
  createdAt: true,
  expiresAt: true,
  revokedAt: true,
  rotatedAt: true,
  lastUsedAt: true,
} as const;

function generateKey() {
  const rawKey = `integris_live_${randomBytes(32).toString("base64url")}`;
  return {
    rawKey,
    keyHash: createHash("sha256").update(rawKey).digest("hex"),
    prefix: rawKey.slice(0, 24),
  };
}

@Injectable()
export class ApiKeysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(auth: AuthenticatedUser) {
    requireRoles(auth, organizationAdministrators);
    return this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.apiKey.findMany({
        where: { organizationId: auth.organizationId },
        select: apiKeyFields,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      }),
    );
  }

  async create(auth: AuthenticatedUser, input: CreateApiKeyDto) {
    requireRoles(auth, organizationAdministrators);
    const { rawKey, keyHash, prefix } = generateKey();
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null;
    const record = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.apiKey.create({
        data: {
          organizationId: auth.organizationId,
          name: input.name.trim(),
          keyHash,
          prefix,
          scopes: [...new Set(input.scopes)],
          expiresAt,
        },
        select: apiKeyFields,
      }),
    );
    await this.audit.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: "api_key.created",
      resourceType: "api_key",
      resourceId: record.id,
      details: { name: record.name, scopes: record.scopes.join(" ") },
    });
    return { ...record, key: rawKey };
  }

  /**
   * Issues a replacement with the same name, scopes and lifetime. The old key keeps working
   * for 24 hours (or until its own expiry, if sooner) so applications can switch over.
   */
  async rotate(auth: AuthenticatedUser, keyId: string) {
    requireRoles(auth, organizationAdministrators);
    const { rawKey, keyHash, prefix } = generateKey();
    const record = await this.prisma.withOrganization(auth.organizationId, async (transaction) => {
      const old = await transaction.apiKey.findUnique({ where: { id: keyId } });
      if (!old) {
        throw new NotFoundException("API key not found.");
      }
      const now = new Date();
      if (old.revokedAt || (old.expiresAt && old.expiresAt <= now)) {
        throw new ConflictException("Only an active API key can be rotated.");
      }
      const graceEnd = new Date(now.getTime() + rotationGracePeriodMs);
      // Conditional update, so two simultaneous requests cannot both rotate the key.
      const claimed = await transaction.apiKey.updateMany({
        where: { id: keyId, revokedAt: null, rotatedAt: null },
        data: {
          rotatedAt: now,
          expiresAt: old.expiresAt && old.expiresAt < graceEnd ? old.expiresAt : graceEnd,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException("This API key has already been rotated.");
      }
      return transaction.apiKey.create({
        data: {
          organizationId: auth.organizationId,
          integrationId: old.integrationId,
          name: old.name,
          keyHash,
          prefix,
          scopes: old.scopes,
          expiresAt: old.expiresAt
            ? new Date(now.getTime() + (old.expiresAt.getTime() - old.createdAt.getTime()))
            : null,
        },
        select: apiKeyFields,
      });
    });
    await this.audit.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: "api_key.rotated",
      resourceType: "api_key",
      resourceId: keyId,
      details: { newKeyId: record.id },
    });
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
    await this.audit.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: "api_key.revoked",
      resourceType: "api_key",
      resourceId: keyId,
    });
  }
}
