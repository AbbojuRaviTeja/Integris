import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../auth/auth.types";
import { requireRoles, workspaceWriters } from "../common/authorization";
import { PrismaService } from "../database/prisma.service";
import { targetKey } from "../events/failure-rules";
import { lockIncidents } from "../events/incident-state";
import type { Prisma } from "../generated/prisma/client";
import type { ExpectedResponseDto } from "./expected-response.dto";
import {
  compareShapes,
  describeChange,
  shapeFromExample,
  type Shape,
  type ShapeChange,
} from "./shape";

@Injectable()
export class ResponseSchemasService {
  constructor(private readonly prisma: PrismaService) {}

  /** Every confirmed version, newest first. Changes not yet confirmed are left out. */
  async list(user: AuthenticatedUser) {
    const versions = await this.prisma.withOrganization(user.organizationId, (transaction) =>
      transaction.responseSchema.findMany({
        where: { status: { not: "CANDIDATE" } },
        orderBy: [{ firstSeenAt: "desc" }, { version: "desc" }],
        take: 100,
        select: {
          id: true,
          integrationId: true,
          environment: true,
          operation: true,
          endpoint: true,
          version: true,
          status: true,
          pinned: true,
          observations: true,
          changes: true,
          classification: true,
          firstSeenAt: true,
          lastSeenAt: true,
          integration: { select: { name: true } },
        },
      }),
    );
    return versions.map((version) => ({
      ...version,
      changes: described((version.changes ?? []) as unknown as ShapeChange[]),
    }));
  }

  /**
   * Makes the shape of an example the expected response of one operation. It becomes a new
   * version that observed responses are compared with but never replace.
   */
  async setExpected(user: AuthenticatedUser, integrationId: string, input: ExpectedResponseDto) {
    requireRoles(user, workspaceWriters);
    let shape: Shape;
    try {
      shape = shapeFromExample(input.example);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
    const operation = input.operation.trim();
    const endpoint = input.endpoint?.trim() || null;

    return this.prisma.withOrganization(user.organizationId, async (transaction) => {
      const integration = await transaction.integration.findUnique({
        where: { id: integrationId },
        select: { environment: true },
      });
      if (!integration) throw new NotFoundException("Integration not found.");
      // The worker changes these rows under the same lock.
      await lockIncidents(transaction, user.organizationId, integrationId);
      const key = targetKey(integrationId, integration.environment, operation, endpoint);
      const where = { integrationId, targetKey: key };
      const latest = await transaction.responseSchema.findFirst({
        where: { ...where, status: { not: "CANDIDATE" } },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      await transaction.responseSchema.deleteMany({ where: { ...where, status: "CANDIDATE" } });
      await transaction.responseSchema.updateMany({
        where: { ...where, status: { not: "SUPERSEDED" } },
        data: { status: "SUPERSEDED", pinned: false },
      });
      const now = new Date();
      return transaction.responseSchema.create({
        data: {
          id: randomUUID(),
          organizationId: user.organizationId,
          integrationId,
          environment: integration.environment,
          targetKey: key,
          operation,
          endpoint,
          version: (latest?.version ?? 0) + 1,
          status: "CURRENT",
          pinned: true,
          observations: 0,
          shape: shape as unknown as Prisma.InputJsonValue,
          firstSeenAt: now,
          lastSeenAt: now,
        },
        select: { id: true, operation: true, endpoint: true, version: true, shape: true },
      });
    });
  }

  /** The version stays as it is, and can be replaced by observed responses again. */
  async stopExpecting(user: AuthenticatedUser, integrationId: string, versionId: string) {
    requireRoles(user, workspaceWriters);
    const { count } = await this.prisma.withOrganization(user.organizationId, (transaction) =>
      transaction.responseSchema.updateMany({
        where: { id: versionId, integrationId, pinned: true },
        data: { pinned: false },
      }),
    );
    if (!count) throw new NotFoundException("No expected response found.");
  }

  async get(user: AuthenticatedUser, id: string) {
    return this.find(user, id);
  }

  /** What is different in version `to`, compared with version `from`. */
  async compare(user: AuthenticatedUser, fromId: string, toId: string) {
    const [from, to] = await Promise.all([this.find(user, fromId), this.find(user, toId)]);
    return {
      from,
      to,
      changes: described(
        compareShapes(from.shape as unknown as Shape, to.shape as unknown as Shape),
      ),
    };
  }

  private async find(user: AuthenticatedUser, id: string) {
    const version = await this.prisma.withOrganization(user.organizationId, (transaction) =>
      transaction.responseSchema.findUnique({
        where: { id },
        select: { id: true, operation: true, endpoint: true, version: true, shape: true },
      }),
    );
    if (!version) throw new NotFoundException("Schema version not found.");
    return version;
  }
}

function described(changes: ShapeChange[]) {
  return changes.map((change) => ({ ...change, description: describeChange(change) }));
}
