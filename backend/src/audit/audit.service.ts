import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../database/prisma.service";
import { currentRequest } from "../common/request-context";

export type AuditEntry = {
  organizationId: string;
  /** The person who did it; null when the system did. */
  actorId: string | null;
  /** What happened, as `thing.verb`, for example `api_key.revoked`. */
  action: string;
  resourceType: string;
  resourceId?: string | undefined;
  /** Small facts about the change. Never put secrets or personal data here. */
  details?: Record<string, string | number | boolean | null> | undefined;
};

/** Records who did what, so a workspace can answer "who changed this?". */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Writes an entry. A failure is logged but does not undo the action it describes: losing
   * an entry is better than refusing a legitimate change, and the log line shows it happened.
   */
  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.withOrganization(entry.organizationId, (transaction) =>
        transaction.auditLog.create({
          data: {
            organizationId: entry.organizationId,
            actorId: entry.actorId,
            action: entry.action,
            resourceType: entry.resourceType,
            resourceId: entry.resourceId ?? null,
            ipAddress: currentRequest()?.ip ?? null,
            ...(entry.details ? { details: entry.details as Prisma.InputJsonObject } : {}),
          },
        }),
      );
    } catch (error) {
      this.logger.error(`Could not write audit entry ${entry.action}: ${String(error)}`);
    }
  }

  async list(organizationId: string, options: { before?: Date; limit: number }) {
    return this.prisma.withOrganization(organizationId, async (transaction) => {
      const rows = await transaction.auditLog.findMany({
        where: options.before ? { timestamp: { lt: options.before } } : {},
        orderBy: [{ timestamp: "desc" }, { id: "desc" }],
        take: options.limit,
        include: { actor: { select: { name: true, email: true } } },
      });
      return rows.map((row) => ({
        id: row.id,
        action: row.action,
        resourceType: row.resourceType,
        resourceId: row.resourceId,
        details: row.details,
        ipAddress: row.ipAddress,
        timestamp: row.timestamp.toISOString(),
        actor: row.actor,
      }));
    });
  }
}
