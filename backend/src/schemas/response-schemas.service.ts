import { Injectable, NotFoundException } from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types";
import { PrismaService } from "../database/prisma.service";
import { compareShapes, describeChange, type Shape, type ShapeChange } from "./shape";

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
