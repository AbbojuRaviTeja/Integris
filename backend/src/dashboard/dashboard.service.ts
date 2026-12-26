import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { CacheService } from "../cache/cache.service";
import { Environment, IncidentStatus } from "../generated/prisma/client";
import {
  compareHealth,
  integrationHealth,
  integrationsWithOpenIncidents,
  recentCalls,
  type Health,
} from "../integrations/health";
import { PrismaService } from "../database/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";

type EventAggregate = {
  requests: number;
  successfulRequests: number;
  failedRequests: number;
  errorRatePercent: number | null;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
};

type EventBucket = {
  bucket: Date;
  requests: number;
  successfulRequests: number;
  failedRequests: number;
  p95LatencyMs: number | null;
};

type IntegrationEventStats = {
  integrationId: string;
  requests: number;
  successfulRequests: number;
  failedRequests: number;
  averageLatencyMs: number | null;
};

const rangeMilliseconds = {
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
} as const;

function percentage(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : Number(((numerator / denominator) * 100).toFixed(2));
}

/** How out of date the dashboard's numbers may be. */
const defaultCacheSeconds = 15;

@Injectable()
export class DashboardService {
  private readonly cacheSeconds: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    config: ConfigService,
  ) {
    this.cacheSeconds = Number(config.get("DASHBOARD_CACHE_SECONDS", defaultCacheSeconds));
    if (!Number.isInteger(this.cacheSeconds) || this.cacheSeconds < 0) {
      throw new Error("DASHBOARD_CACHE_SECONDS must be zero or a positive integer.");
    }
  }

  async getSummary(
    auth: AuthenticatedUser,
    query: { environment?: Environment; range?: "24h" | "7d" | "30d" },
  ) {
    const environment = query.environment ?? Environment.PRODUCTION;
    const range = query.range ?? "24h";
    return this.cache.remember(
      auth.organizationId,
      "dashboard",
      `${environment}:${range}`,
      this.cacheSeconds,
      () => this.buildSummary(auth.organizationId, environment, range),
    );
  }

  private async buildSummary(
    organizationId: string,
    environment: Environment,
    range: "24h" | "7d" | "30d",
  ) {
    const since = new Date(Date.now() - rangeMilliseconds[range]);
    const bucketUnit = range === "24h" ? "hour" : "day";

    return this.prisma.withOrganization(organizationId, async (transaction) => {
      const organization = await transaction.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: { id: true, name: true, slug: true },
      });
      const integrations = await transaction.integration.findMany({
        where: { environment },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        take: 200,
        select: {
          id: true,
          name: true,
          provider: true,
          environment: true,
          status: true,
          monitoringEnabled: true,
          updatedAt: true,
        },
      });
      // Health always looks at the last 24 hours, whatever range the charts show.
      const lastDay = await recentCalls(transaction);
      const withIncidents = await integrationsWithOpenIncidents(transaction);
      const activeIncidentCount = await transaction.incident.count({
        where: { environment, status: { not: IncidentStatus.RESOLVED } },
      });
      const incidents = await transaction.incident.findMany({
        where: { environment, status: { not: IncidentStatus.RESOLVED } },
        orderBy: [{ lastSeenAt: "desc" }, { id: "asc" }],
        take: 5,
        include: {
          integration: { select: { name: true, provider: true } },
          _count: { select: { events: true } },
        },
      });
      const aggregateRows = await transaction.$queryRaw<EventAggregate[]>`
          SELECT
            COUNT(*)::int AS requests,
            COUNT(*) FILTER (
              WHERE status_code >= 200 AND status_code < 400 AND error_type IS NULL
            )::int AS "successfulRequests",
            COUNT(*) FILTER (
              WHERE status_code >= 400 OR error_type IS NOT NULL
            )::int AS "failedRequests",
            CASE
              WHEN COUNT(*) FILTER (
                WHERE (status_code >= 200 AND status_code < 400 AND error_type IS NULL)
                  OR status_code >= 400
                  OR error_type IS NOT NULL
              ) = 0 THEN NULL
              ELSE ROUND(
                (COUNT(*) FILTER (WHERE status_code >= 400 OR error_type IS NOT NULL))::numeric
                * 100 / COUNT(*) FILTER (
                  WHERE (status_code >= 200 AND status_code < 400 AND error_type IS NULL)
                    OR status_code >= 400
                    OR error_type IS NOT NULL
                ),
                2
              )::float8
            END AS "errorRatePercent",
            percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)
              FILTER (WHERE latency_ms IS NOT NULL) AS "p50LatencyMs",
            percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)
              FILTER (WHERE latency_ms IS NOT NULL) AS "p95LatencyMs"
          FROM api_events
          WHERE environment = ${environment}::"environment"
            AND timestamp >= ${since}
        `;
      const bucketRows = await transaction.$queryRaw<EventBucket[]>`
          SELECT
            date_trunc(${bucketUnit}, timestamp) AS bucket,
            COUNT(*)::int AS requests,
            percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)
              FILTER (WHERE latency_ms IS NOT NULL) AS "p95LatencyMs",
            COUNT(*) FILTER (
              WHERE status_code >= 200 AND status_code < 400 AND error_type IS NULL
            )::int AS "successfulRequests",
            COUNT(*) FILTER (
              WHERE status_code >= 400 OR error_type IS NOT NULL
            )::int AS "failedRequests"
          FROM api_events
          WHERE environment = ${environment}::"environment"
            AND timestamp >= ${since}
          GROUP BY bucket
          ORDER BY bucket ASC
        `;
      const integrationStatsRows = await transaction.$queryRaw<IntegrationEventStats[]>`
          SELECT
            integration_id AS "integrationId",
            COUNT(*)::int AS requests,
            COUNT(*) FILTER (
              WHERE status_code >= 200 AND status_code < 400 AND error_type IS NULL
            )::int AS "successfulRequests",
            COUNT(*) FILTER (
              WHERE status_code >= 400 OR error_type IS NOT NULL
            )::int AS "failedRequests",
            ROUND(AVG(latency_ms))::int AS "averageLatencyMs"
          FROM api_events
          WHERE environment = ${environment}::"environment"
            AND timestamp >= ${since}
          GROUP BY integration_id
        `;

      const aggregate = aggregateRows[0];
      const integrationStats = new Map(integrationStatsRows.map((row) => [row.integrationId, row]));
      const integrationsWithMetrics = integrations
        .map((integration) => {
          const stats = integrationStats.get(integration.id);
          const classifiedRequests =
            (stats?.successfulRequests ?? 0) + (stats?.failedRequests ?? 0);
          const recent = lastDay.get(integration.id);
          return {
            ...integration,
            status: integrationHealth({
              status: integration.status,
              successes: recent?.successes ?? 0,
              failures: recent?.failures ?? 0,
              openIncident: withIncidents.has(integration.id),
            }),
            successRatePercent: stats
              ? percentage(stats.successfulRequests, classifiedRequests)
              : null,
            requestCount: stats?.requests ?? 0,
            averageLatencyMs: stats?.averageLatencyMs ?? null,
          };
        })
        .sort(compareHealth);
      const countIntegrationsWithStatus = (status: Health) =>
        integrationsWithMetrics.filter((integration) => integration.status === status).length;

      return {
        organization,
        environment,
        range,
        generatedAt: new Date().toISOString(),
        metrics: {
          totalIntegrations: integrations.length,
          healthyIntegrations: countIntegrationsWithStatus("HEALTHY"),
          degradedIntegrations: countIntegrationsWithStatus("DEGRADED"),
          failingIntegrations: countIntegrationsWithStatus("FAILING"),
          activeIncidents: activeIncidentCount,
          requestCount: aggregate?.requests ?? 0,
          errorRatePercent: aggregate?.errorRatePercent ?? null,
          p50LatencyMs: aggregate?.p50LatencyMs ?? null,
          p95LatencyMs: aggregate?.p95LatencyMs ?? null,
        },
        trend: bucketRows.map((bucket) => {
          const classifiedRequests = bucket.successfulRequests + bucket.failedRequests;
          return {
            time: bucket.bucket.toISOString(),
            successfulRequests: bucket.successfulRequests,
            failedRequests: bucket.failedRequests,
            successPercent: percentage(bucket.successfulRequests, classifiedRequests),
            errorPercent: percentage(bucket.failedRequests, classifiedRequests),
            requests: bucket.requests,
            p95LatencyMs: bucket.p95LatencyMs,
          };
        }),
        // The ones that need attention come first.
        integrations: integrationsWithMetrics.slice(0, 8),
        incidents: incidents.map((incident) => ({
          id: incident.id,
          title: incident.title,
          description: incident.description,
          category: incident.category,
          severity: incident.severity,
          status: incident.status,
          environment: incident.environment,
          firstSeenAt: incident.firstSeenAt.toISOString(),
          lastSeenAt: incident.lastSeenAt.toISOString(),
          eventCount: incident._count.events,
          integration: incident.integration,
        })),
      };
    });
  }
}
