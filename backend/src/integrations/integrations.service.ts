import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { Environment, type IntegrationStatus } from "../generated/prisma/client";
import { CacheService } from "../cache/cache.service";
import { UsageService } from "../billing/usage.service";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../database/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { requireRoles, workspaceWriters } from "../common/authorization";
import {
  integrationHealth,
  integrationsWithOpenIncidents,
  recentCalls,
  type RecentCalls,
} from "./health";
import type {
  CreateIntegrationDto,
  IntegrationEndpointDto,
  UpdateIntegrationDto,
} from "./integrations.dto";

type IntegrationSnapshot = {
  name: string;
  provider: string;
  environment: Environment;
  monitoringEnabled: boolean;
  endpoints: Array<{
    method: string;
    path: string;
    expectedStatus: number | null;
    enabled: boolean;
  }>;
};

function isUniqueConstraint(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** An integration as people see it: with its health and its calls in the last 24 hours. */
function withHealth<T extends { status: IntegrationStatus }>(
  integration: T,
  calls: RecentCalls | undefined,
  openIncident: boolean,
) {
  const successes = calls?.successes ?? 0;
  const failures = calls?.failures ?? 0;
  return {
    ...integration,
    status: integrationHealth({ status: integration.status, successes, failures, openIncident }),
    successRatePercent:
      successes + failures === 0
        ? null
        : Number(((successes * 100) / (successes + failures)).toFixed(2)),
    requestCount: calls?.requests ?? 0,
    averageLatencyMs: calls?.averageLatencyMs ?? null,
  };
}

@Injectable()
export class IntegrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly audit: AuditService,
    private readonly usage: UsageService,
  ) {}

  async list(auth: AuthenticatedUser, environment?: Environment) {
    return this.listForOrganization(auth.organizationId, environment);
  }

  async listForOrganization(organizationId: string, environment?: Environment) {
    return this.prisma.withOrganization(organizationId, async (transaction) => {
      const where = environment ? { environment } : {};
      const integrations = await transaction.integration.findMany({
        where,
        include: { endpoints: { orderBy: [{ method: "asc" }, { endpoint: "asc" }] } },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        take: 200,
      });
      const calls = await recentCalls(transaction);
      const withIncidents = await integrationsWithOpenIncidents(transaction);
      return integrations.map((integration) =>
        withHealth(integration, calls.get(integration.id), withIncidents.has(integration.id)),
      );
    });
  }

  async get(auth: AuthenticatedUser, integrationId: string) {
    return this.prisma.withOrganization(auth.organizationId, async (transaction) => {
      const integration = await transaction.integration.findUnique({
        where: { id: integrationId },
        include: { endpoints: { orderBy: [{ method: "asc" }, { endpoint: "asc" }] } },
      });
      if (!integration) {
        throw new NotFoundException("Integration not found.");
      }
      const calls = await recentCalls(transaction);
      const withIncidents = await integrationsWithOpenIncidents(transaction);
      return withHealth(integration, calls.get(integrationId), withIncidents.has(integrationId));
    });
  }

  async create(auth: AuthenticatedUser, input: CreateIntegrationDto) {
    requireRoles(auth, workspaceWriters);
    await this.usage.assertCanAdd(auth.organizationId, "integrations");
    try {
      const created = await this.change(auth.organizationId, async (transaction) => {
        const monitoringEnabled = input.monitoringEnabled ?? true;
        const integration = await transaction.integration.create({
          data: {
            organizationId: auth.organizationId,
            name: input.name.trim(),
            provider: input.provider,
            environment: input.environment ?? Environment.DEVELOPMENT,
            monitoringEnabled,
            status: monitoringEnabled ? "DEGRADED" : "DISABLED",
          },
          include: { endpoints: true },
        });
        await this.saveSnapshot(transaction, auth.organizationId, integration.id);
        return integration;
      });
      await this.audit.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: "integration.created",
        resourceType: "integration",
        resourceId: created.id,
        details: { name: created.name },
      });
      return created;
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new ConflictException("An integration with this name already exists.");
      }
      throw error;
    }
  }

  async update(auth: AuthenticatedUser, integrationId: string, input: UpdateIntegrationDto) {
    requireRoles(auth, workspaceWriters);
    try {
      return await this.change(auth.organizationId, async (transaction) => {
        const existing = await transaction.integration.findUnique({ where: { id: integrationId } });
        if (!existing) {
          throw new NotFoundException("Integration not found.");
        }
        const integration = await transaction.integration.update({
          where: { id: integrationId },
          data: {
            ...(input.name === undefined ? {} : { name: input.name.trim() }),
            ...(input.provider === undefined ? {} : { provider: input.provider }),
            ...(input.environment === undefined ? {} : { environment: input.environment }),
            ...(input.monitoringEnabled === undefined
              ? {}
              : {
                  monitoringEnabled: input.monitoringEnabled,
                  ...(input.monitoringEnabled
                    ? { status: existing.status === "DISABLED" ? "DEGRADED" : existing.status }
                    : { status: "DISABLED" }),
                }),
          },
          include: { endpoints: true },
        });
        await this.saveSnapshot(transaction, auth.organizationId, integrationId);
        return integration;
      });
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new ConflictException("An integration with this name already exists.");
      }
      throw error;
    }
  }

  async remove(auth: AuthenticatedUser, integrationId: string): Promise<void> {
    requireRoles(auth, workspaceWriters);
    await this.change(auth.organizationId, async (transaction) => {
      const result = await transaction.integration.deleteMany({ where: { id: integrationId } });
      if (result.count === 0) {
        throw new NotFoundException("Integration not found.");
      }
    });
    await this.audit.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: "integration.deleted",
      resourceType: "integration",
      resourceId: integrationId,
    });
  }

  async addEndpoint(auth: AuthenticatedUser, integrationId: string, input: IntegrationEndpointDto) {
    requireRoles(auth, workspaceWriters);
    try {
      return await this.change(auth.organizationId, async (transaction) => {
        await this.requireIntegration(transaction, integrationId);
        const endpoint = await transaction.apiEndpoint.create({
          data: {
            organizationId: auth.organizationId,
            integrationId,
            method: input.method,
            endpoint: input.path,
            expectedStatus: input.expectedStatus ?? null,
            enabled: input.enabled ?? true,
          },
        });
        await transaction.integration.update({
          where: { id: integrationId },
          data: { updatedAt: new Date() },
        });
        await this.saveSnapshot(transaction, auth.organizationId, integrationId);
        return endpoint;
      });
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new ConflictException("This method and endpoint already exist.");
      }
      throw error;
    }
  }

  async updateEndpoint(
    auth: AuthenticatedUser,
    integrationId: string,
    endpointId: string,
    input: Partial<IntegrationEndpointDto>,
  ) {
    requireRoles(auth, workspaceWriters);
    try {
      return await this.change(auth.organizationId, async (transaction) => {
        await this.requireIntegration(transaction, integrationId);
        const result = await transaction.apiEndpoint.updateMany({
          where: { id: endpointId, integrationId },
          data: {
            ...(input.method === undefined ? {} : { method: input.method }),
            ...(input.path === undefined ? {} : { endpoint: input.path }),
            ...(input.expectedStatus === undefined ? {} : { expectedStatus: input.expectedStatus }),
            ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
          },
        });
        if (result.count === 0) {
          throw new NotFoundException("Endpoint not found.");
        }
        const endpoint = await transaction.apiEndpoint.findUniqueOrThrow({
          where: { id: endpointId },
        });
        await transaction.integration.update({
          where: { id: integrationId },
          data: { updatedAt: new Date() },
        });
        await this.saveSnapshot(transaction, auth.organizationId, integrationId);
        return endpoint;
      });
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new ConflictException("This method and endpoint already exist.");
      }
      throw error;
    }
  }

  async removeEndpoint(auth: AuthenticatedUser, integrationId: string, endpointId: string) {
    requireRoles(auth, workspaceWriters);
    await this.change(auth.organizationId, async (transaction) => {
      await this.requireIntegration(transaction, integrationId);
      const result = await transaction.apiEndpoint.deleteMany({
        where: { id: endpointId, integrationId },
      });
      if (result.count === 0) {
        throw new NotFoundException("Endpoint not found.");
      }
      await transaction.integration.update({
        where: { id: integrationId },
        data: { updatedAt: new Date() },
      });
      await this.saveSnapshot(transaction, auth.organizationId, integrationId);
    });
  }

  async listSchemaHistory(auth: AuthenticatedUser, integrationId?: string) {
    return this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.integrationConfig.findMany({
        where: integrationId ? { integrationId } : {},
        include: { integration: { select: { id: true, name: true, provider: true } } },
        orderBy: [{ updatedAt: "desc" }, { version: "desc" }],
        take: 200,
      }),
    );
  }

  /** Writes in one transaction, then drops cached data that the write made out of date. */
  private async change<T>(
    organizationId: string,
    work: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const result = await this.prisma.withOrganization(organizationId, work);
    // Only after the commit: earlier, a reader could cache the old data again.
    await this.cache.invalidate(organizationId, "integrations", "dashboard");
    return result;
  }

  private async requireIntegration(
    transaction: Prisma.TransactionClient,
    integrationId: string,
  ): Promise<void> {
    const exists = await transaction.integration.findUnique({
      where: { id: integrationId },
      select: { id: true },
    });
    if (!exists) {
      throw new NotFoundException("Integration not found.");
    }
  }

  private async saveSnapshot(
    transaction: Prisma.TransactionClient,
    organizationId: string,
    integrationId: string,
  ): Promise<void> {
    const lockKey = `${organizationId}:${integrationId}`;
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
    const integration = await transaction.integration.findUniqueOrThrow({
      where: { id: integrationId },
      include: { endpoints: { orderBy: [{ method: "asc" }, { endpoint: "asc" }] } },
    });
    const latest = await transaction.integrationConfig.findFirst({
      where: { integrationId },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const snapshot: IntegrationSnapshot = {
      name: integration.name,
      provider: integration.provider,
      environment: integration.environment,
      monitoringEnabled: integration.monitoringEnabled,
      endpoints: integration.endpoints.map((endpoint) => ({
        method: endpoint.method,
        path: endpoint.endpoint,
        expectedStatus: endpoint.expectedStatus,
        enabled: endpoint.enabled,
      })),
    };
    await transaction.integrationConfig.create({
      data: {
        organizationId,
        integrationId,
        version: (latest?.version ?? 0) + 1,
        config: snapshot as Prisma.InputJsonValue,
      },
    });
  }
}
