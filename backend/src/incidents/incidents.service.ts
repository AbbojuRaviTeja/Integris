import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { IncidentSeverity, IncidentStatus, IntegrationStatus } from "../generated/prisma/client";
import type { AuthenticatedUser } from "../auth/auth.types";
import { PrismaService } from "../database/prisma.service";
import { requireRoles, workspaceWriters } from "../common/authorization";
import type { IncidentListQueryDto, UpdateIncidentStatusDto } from "./incidents.dto";

@Injectable()
export class IncidentsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(auth: AuthenticatedUser, query: IncidentListQueryDto) {
    const search = query.search?.trim();
    return this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.incident.findMany({
        where: {
          ...(query.status ? { status: query.status } : {}),
          ...(query.severity ? { severity: query.severity } : {}),
          ...(query.environment ? { environment: query.environment } : {}),
          ...(search
            ? {
                OR: [
                  { title: { contains: search, mode: "insensitive" } },
                  { description: { contains: search, mode: "insensitive" } },
                  { integration: { name: { contains: search, mode: "insensitive" } } },
                ],
              }
            : {}),
        },
        include: {
          integration: { select: { id: true, name: true, provider: true } },
          _count: { select: { events: true } },
        },
        orderBy: [{ lastSeenAt: "desc" }, { id: "asc" }],
        take: 200,
      }),
    );
  }

  async get(auth: AuthenticatedUser, incidentId: string) {
    return this.prisma.withOrganization(auth.organizationId, async (transaction) => {
      const incident = await transaction.incident.findUnique({
        where: { id: incidentId },
        include: {
          integration: { select: { id: true, name: true, provider: true } },
          events: {
            include: { event: true },
            orderBy: { createdAt: "desc" },
            take: 100,
          },
          statusHistory: {
            include: { changedBy: { select: { name: true, email: true } } },
            orderBy: { createdAt: "asc" },
          },
          _count: { select: { events: true } },
        },
      });
      if (!incident) {
        throw new NotFoundException("Incident not found.");
      }
      return incident;
    });
  }

  async updateStatus(auth: AuthenticatedUser, incidentId: string, input: UpdateIncidentStatusDto) {
    requireRoles(auth, workspaceWriters);
    return this.prisma.withOrganization(auth.organizationId, async (transaction) => {
      const incident = await transaction.incident.findUnique({
        where: { id: incidentId },
        select: { id: true, integrationId: true, status: true, severity: true },
      });
      if (!incident) {
        throw new NotFoundException("Incident not found.");
      }
      if (incident.status === input.status) {
        throw new BadRequestException("Incident is already in that status.");
      }
      if (incident.status === IncidentStatus.RESOLVED && input.status !== IncidentStatus.OPEN) {
        throw new BadRequestException("Resolved incidents can only be reopened as open.");
      }
      if (
        incident.status !== IncidentStatus.RESOLVED &&
        input.status === IncidentStatus.OPEN &&
        incident.status !== IncidentStatus.ACKNOWLEDGED &&
        incident.status !== IncidentStatus.MONITORING
      ) {
        throw new BadRequestException(
          "This incident cannot transition to open from its current status.",
        );
      }

      const updated = await transaction.incident.update({
        where: { id: incident.id },
        data: {
          status: input.status,
          resolvedAt: input.status === IncidentStatus.RESOLVED ? new Date() : null,
        },
      });
      await transaction.incidentStatusHistory.create({
        data: {
          organizationId: auth.organizationId,
          incidentId: incident.id,
          fromStatus: incident.status,
          toStatus: input.status,
          changedById: auth.userId,
        },
      });

      const remainingIncidents = await transaction.incident.findMany({
        where: {
          integrationId: incident.integrationId,
          status: { not: IncidentStatus.RESOLVED },
        },
        select: { severity: true },
      });
      const integration = await transaction.integration.findUniqueOrThrow({
        where: { id: incident.integrationId },
        select: { monitoringEnabled: true },
      });
      const latestEvent = await transaction.apiEvent.findFirst({
        where: { integrationId: incident.integrationId },
        orderBy: [{ timestamp: "desc" }, { id: "asc" }],
        select: { statusCode: true, errorType: true },
      });
      const integrationStatus = !integration.monitoringEnabled
        ? IntegrationStatus.DISABLED
        : remainingIncidents.some(
              (item) =>
                item.severity === IncidentSeverity.HIGH ||
                item.severity === IncidentSeverity.CRITICAL,
            )
          ? IntegrationStatus.FAILING
          : remainingIncidents.length > 0
            ? IntegrationStatus.DEGRADED
            : latestEvent &&
                latestEvent.statusCode !== null &&
                latestEvent.statusCode >= 200 &&
                latestEvent.statusCode < 400 &&
                latestEvent.errorType === null
              ? IntegrationStatus.HEALTHY
              : IntegrationStatus.DEGRADED;
      await transaction.integration.update({
        where: { id: incident.integrationId },
        data: { status: integrationStatus, updatedAt: new Date() },
      });
      return updated;
    });
  }
}
