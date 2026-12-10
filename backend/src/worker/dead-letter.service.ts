import { Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Job, Queue } from "bullmq";
import { PrismaService } from "../database/prisma.service";
import { ingestJobName, type IngestJob } from "../events/event-queue";
import { Prisma } from "../generated/prisma/client";

/**
 * Moves batches that ran out of attempts from Redis to the failed batches table. A job is
 * removed from Redis only after it has been saved, so nothing is lost if the database is
 * down: the next sweep tries again.
 */
@Injectable()
export class DeadLetterService {
  private readonly logger = new Logger(DeadLetterService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Saves the job if it has no attempts left. */
  async keepIfFinished(job: Job<IngestJob>): Promise<void> {
    try {
      if ((await job.getState()) !== "failed") return;
      const { apiKey, events } = job.data;
      // Jobs queued by an older version have no batch ID.
      const id = job.data.batchId ?? randomUUID();
      const outcome = {
        reason: job.failedReason || "Processing failed unexpectedly.",
        attempts: job.attemptsMade,
        status: "FAILED" as const,
        failedAt: new Date(job.finishedOn ?? Date.now()),
      };
      await this.prisma.withOrganization(apiKey.organizationId, (transaction) =>
        transaction.failedBatch.upsert({
          where: { id },
          create: {
            id,
            organizationId: apiKey.organizationId,
            apiKeyId: apiKey.id,
            apiKeyIntegrationId: apiKey.integrationId,
            events: events as unknown as Prisma.InputJsonValue,
            eventCount: events.length,
            ...outcome,
          },
          update: outcome,
        }),
      );
      await job.remove();
      this.logger.warn(`Kept failed batch ${id} (${events.length} events): ${outcome.reason}`);
    } catch (error) {
      // The workspace no longer exists, so there is nobody to keep this for.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
        await job.remove();
        this.logger.warn(`Discarded failed job ${job.id}: its workspace no longer exists.`);
        return;
      }
      this.logger.error(`Could not keep failed job ${job.id}; will retry: ${String(error)}`);
    }
  }

  /** Catches jobs that failed while the database was unavailable. */
  async sweep(queue: Queue<IngestJob>): Promise<void> {
    for (const job of await queue.getFailed(0, 499)) {
      if (job?.name === ingestJobName) await this.keepIfFinished(job);
    }
  }

  async markReplayed(organizationId: string, batchId: string): Promise<void> {
    await this.prisma.withOrganization(organizationId, (transaction) =>
      transaction.failedBatch.updateMany({
        where: { id: batchId },
        data: { status: "REPLAYED" },
      }),
    );
  }
}
