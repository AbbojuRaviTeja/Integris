import { Injectable, NotFoundException } from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types";
import { requireRoles, workspaceWriters } from "../common/authorization";
import { PrismaService } from "../database/prisma.service";
import { Prisma } from "../generated/prisma/client";
import type { DetectionSettingsDto } from "./detection.dto";
import { defaultRules, type DetectionSettings } from "./rules";

@Injectable()
export class DetectionService {
  constructor(private readonly prisma: PrismaService) {}

  async get(user: AuthenticatedUser, integrationId: string) {
    return this.prisma.withOrganization(user.organizationId, async (transaction) => {
      await requireIntegration(transaction, integrationId);
      const saved = await transaction.detectionSettings.findUnique({ where: { integrationId } });
      return {
        settings: (saved?.settings ?? {}) as DetectionSettings,
        defaults: defaultRules,
      };
    });
  }

  /** Replaces all settings; whatever is left out goes back to its default. */
  async replace(user: AuthenticatedUser, integrationId: string, input: DetectionSettingsDto) {
    requireRoles(user, workspaceWriters);
    const settings = JSON.parse(JSON.stringify(input)) as Prisma.InputJsonObject;
    return this.prisma.withOrganization(user.organizationId, async (transaction) => {
      await requireIntegration(transaction, integrationId);
      await transaction.detectionSettings.upsert({
        where: { integrationId },
        create: { integrationId, organizationId: user.organizationId, settings },
        update: { settings },
      });
      return { settings, defaults: defaultRules };
    });
  }
}

async function requireIntegration(transaction: Prisma.TransactionClient, id: string) {
  const found = await transaction.integration.count({ where: { id } });
  if (!found) throw new NotFoundException("Integration not found.");
}
