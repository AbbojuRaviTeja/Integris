import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types";
import { requireRoles, workspaceWriters } from "../common/authorization";
import { PrismaService } from "../database/prisma.service";
import { EventIngestionService } from "./event-ingestion.service";
import type { IngestEventDto } from "./events.dto";

const summaryFields = {
  id: true,
  status: true,
  reason: true,
  attempts: true,
  eventCount: true,
  replayCount: true,
  failedAt: true,
  replayedAt: true,
} as const;

/** Lets a workspace see the batches the worker gave up on and send them again. */
@Injectable()
export class FailedBatchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ingestion: EventIngestionService,
  ) {}

  list(user: AuthenticatedUser) {
    return this.prisma.withOrganization(user.organizationId, (transaction) =>
      transaction.failedBatch.findMany({
        orderBy: { failedAt: "desc" },
        take: 100,
        select: summaryFields,
      }),
    );
  }

  /** Includes the events themselves, as they were received. */
  async get(user: AuthenticatedUser, id: string) {
    const batch = await this.prisma.withOrganization(user.organizationId, (transaction) =>
      transaction.failedBatch.findUnique({
        where: { id },
        select: { ...summaryFields, events: true },
      }),
    );
    if (!batch) throw new NotFoundException("Failed batch not found.");
    return batch;
  }

  /** Only ever started by a person, so a batch that keeps failing cannot loop by itself. */
  async replay(user: AuthenticatedUser, id: string) {
    requireRoles(user, workspaceWriters);
    const batch = await this.prisma.withOrganization(user.organizationId, async (transaction) => {
      // Changing the status in one statement means two clicks cannot both replay it.
      const claimed = await transaction.failedBatch.updateMany({
        where: { id, status: "FAILED" },
        data: { status: "REPLAYING", replayCount: { increment: 1 }, replayedAt: new Date() },
      });
      const found = await transaction.failedBatch.findUnique({ where: { id } });
      if (!found) throw new NotFoundException("Failed batch not found.");
      if (claimed.count === 0) {
        throw new ConflictException("This batch is already being replayed or has succeeded.");
      }
      return found;
    });
    try {
      await this.ingestion.replay({
        batchId: batch.id,
        apiKey: {
          id: batch.apiKeyId,
          organizationId: batch.organizationId,
          integrationId: batch.apiKeyIntegrationId,
          scopes: ["events:write"],
        },
        events: batch.events as unknown as IngestEventDto[],
      });
    } catch (error) {
      await this.prisma.withOrganization(user.organizationId, (transaction) =>
        transaction.failedBatch.update({ where: { id }, data: { status: "FAILED" } }),
      );
      throw error;
    }
    return { queued: batch.eventCount };
  }
}
