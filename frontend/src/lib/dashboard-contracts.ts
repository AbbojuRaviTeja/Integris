import { z } from "zod";

export const dashboardEnvironmentSchema = z.enum(["DEVELOPMENT", "STAGING", "PRODUCTION"]);
export const dashboardRangeSchema = z.enum(["24h", "7d", "30d"]);

export const dashboardSummarySchema = z.object({
  organization: z.object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
  }),
  environment: dashboardEnvironmentSchema,
  range: dashboardRangeSchema,
  generatedAt: z.string().datetime(),
  metrics: z.object({
    totalIntegrations: z.number().int().nonnegative(),
    healthyIntegrations: z.number().int().nonnegative(),
    degradedIntegrations: z.number().int().nonnegative(),
    failingIntegrations: z.number().int().nonnegative(),
    activeIncidents: z.number().int().nonnegative(),
    requestCount: z.number().int().nonnegative(),
    errorRatePercent: z.number().min(0).max(100).nullable(),
    p50LatencyMs: z.number().nonnegative().nullable(),
    p95LatencyMs: z.number().nonnegative().nullable(),
  }),
  trend: z.array(
    z.object({
      time: z.string().datetime(),
      successfulRequests: z.number().int().nonnegative(),
      failedRequests: z.number().int().nonnegative(),
      successPercent: z.number().min(0).max(100).nullable(),
      errorPercent: z.number().min(0).max(100).nullable(),
      requests: z.number().int().nonnegative(),
      p95LatencyMs: z.number().nonnegative().nullable(),
    }),
  ),
  integrations: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      provider: z.string(),
      environment: dashboardEnvironmentSchema,
      status: z.enum(["HEALTHY", "DEGRADED", "FAILING", "DISABLED", "NO_DATA"]),
      monitoringEnabled: z.boolean(),
      updatedAt: z.string().datetime(),
      successRatePercent: z.number().min(0).max(100).nullable(),
      requestCount: z.number().int().nonnegative(),
      averageLatencyMs: z.number().nonnegative().nullable(),
    }),
  ),
  incidents: z.array(
    z.object({
      id: z.string().uuid(),
      title: z.string(),
      description: z.string().nullable(),
      category: z.string(),
      severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
      status: z.enum(["DETECTED", "INVESTIGATING", "IDENTIFIED", "RESOLVED", "REOPENED"]),
      environment: dashboardEnvironmentSchema,
      firstSeenAt: z.string().datetime(),
      lastSeenAt: z.string().datetime(),
      eventCount: z.number().int().nonnegative(),
      integration: z.object({
        name: z.string(),
        provider: z.string(),
      }),
    }),
  ),
});

export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;
