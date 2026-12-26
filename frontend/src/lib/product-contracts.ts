import { z } from "zod";

export const providerSchema = z.object({ name: z.string(), category: z.string() });

export const environmentCodeSchema = z.enum(["DEVELOPMENT", "STAGING", "PRODUCTION"]);
export const organizationRoleSchema = z.enum(["OWNER", "ADMIN", "DEVELOPER", "VIEWER"]);
export const integrationStatusSchema = z.enum(["HEALTHY", "DEGRADED", "FAILING", "DISABLED", "NO_DATA"]);
export const incidentStatusSchema = z.enum(["DETECTED", "INVESTIGATING", "IDENTIFIED", "RESOLVED", "REOPENED"]);

export type IncidentStage = z.infer<typeof incidentStatusSchema>;

export const incidentStageLabels = {
  DETECTED: "Detected",
  INVESTIGATING: "Investigating",
  IDENTIFIED: "Identified",
  RESOLVED: "Resolved",
  REOPENED: "Reopened",
} as const;
export const incidentSeveritySchema = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);

export const integrationEndpointSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  integrationId: z.string().uuid(),
  method: z.string(),
  endpoint: z.string(),
  expectedStatus: z.number().int().nullable(),
  enabled: z.boolean(),
});

export const integrationSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  name: z.string(),
  provider: z.string(),
  environment: environmentCodeSchema,
  status: integrationStatusSchema,
  monitoringEnabled: z.boolean(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  endpoints: z.array(integrationEndpointSchema),
  requestCount: z.number().int().nonnegative().optional(),
  successRatePercent: z.number().min(0).max(100).nullable().optional(),
  averageLatencyMs: z.number().nonnegative().nullable().optional(),
});

export const incidentEventSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  integrationId: z.string().uuid(),
  eventId: z.string(),
  provider: z.string(),
  operation: z.string(),
  method: z.string().nullable(),
  endpoint: z.string().nullable(),
  statusCode: z.number().int().nullable(),
  latencyMs: z.number().int().nullable(),
  errorType: z.string().nullable(),
  timestamp: z.string().datetime(),
  environment: environmentCodeSchema,
  traceId: z.string().nullable(),
});

export const incidentSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  integrationId: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  category: z.string(),
  severity: incidentSeveritySchema,
  status: incidentStatusSchema,
  environment: environmentCodeSchema,
  firstSeenAt: z.string().datetime(),
  lastSeenAt: z.string().datetime(),
  resolvedAt: z.string().datetime().nullable(),
  integration: z.object({ id: z.string().uuid(), name: z.string(), provider: z.string() }),
  _count: z.object({ events: z.number().int().nonnegative() }),
});

export const incidentDetailSchema = incidentSchema.extend({
  groupKey: z.string(),
  summary: z.object({
    endpoints: z.array(
      z.object({ operation: z.string(), endpoint: z.string().nullable(), count: z.number() }),
    ),
    results: z.array(z.object({ result: z.string(), count: z.number() })),
    related: z.array(
      z.object({ id: z.string().uuid(), title: z.string(), status: incidentStatusSchema }),
    ),
    recovery: z.object({ successesSince: z.number(), needed: z.number() }),
  }),
  events: z.array(
    z.object({
      id: z.string().uuid(),
      createdAt: z.string().datetime(),
      event: incidentEventSchema,
    }),
  ),
  statusHistory: z.array(
    z.object({
      id: z.string().uuid(),
      fromStatus: incidentStatusSchema.nullable(),
      toStatus: incidentStatusSchema,
      createdAt: z.string().datetime(),
      changedBy: z.object({ name: z.string(), email: z.string() }).nullable(),
    }),
  ),
});

export const organizationSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  createdAt: z.string().datetime(),
});

export const memberSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string().email(),
  role: organizationRoleSchema,
  status: z.literal("Active"),
});

export const profileSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string().email(),
});

export const createdInvitationSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  role: organizationRoleSchema,
  expiresAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  token: z.string().min(1),
  emailSent: z.boolean(),
});

export const invitationSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  role: organizationRoleSchema,
  expiresAt: z.string().datetime(),
  acceptedAt: z.string().datetime().nullable(),
  revokedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  invitedBy: z.object({ name: z.string(), email: z.string().email() }).nullable(),
});

export const apiKeySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  prefix: z.string(),
  scopes: z.array(z.string()),
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime().nullable(),
  revokedAt: z.string().datetime().nullable(),
  rotatedAt: z.string().datetime().nullable(),
  lastUsedAt: z.string().datetime().nullable(),
});

export const createdApiKeySchema = apiKeySchema.extend({ key: z.string().min(1) });

export const failedBatchSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["FAILED", "REPLAYING", "REPLAYED"]),
  reason: z.string(),
  attempts: z.number(),
  eventCount: z.number(),
  replayCount: z.number(),
  failedAt: z.string().datetime(),
});

// Loose, so settings this app does not show survive being saved again.
export const detectionSettingsSchema = z.looseObject({
  importance: z.enum(["low", "normal", "critical"]).optional(),
  anomaly: z
    .object({
      periodMinutes: z.number(),
      sensitivity: z.number(),
      minPeriods: z.number(),
      minCalls: z.number(),
    })
    .nullish(),
  slowCallMs: z.number().optional(),
  ignoredStatusCodes: z.array(z.number()).optional(),
  errorRate: z
    .object({ percent: z.number(), windowMinutes: z.number(), minCalls: z.number() })
    .nullish(),
  latency: z
    .object({
      percentile: z.number(),
      thresholdMs: z.number(),
      windowMinutes: z.number(),
      minCalls: z.number(),
    })
    .nullish(),
});

export type DetectionSettings = z.infer<typeof detectionSettingsSchema>;

export const responseVersionSchema = z.object({
  id: z.string().uuid(),
  integrationId: z.string().uuid(),
  endpoint: z.string().nullable(),
  /** Given by a person as the expected response, rather than learned. */
  pinned: z.boolean(),
  operation: z.string(),
  version: z.number(),
  status: z.enum(["LEARNING", "CURRENT", "SUPERSEDED"]),
  classification: z.enum(["BREAKING", "POTENTIALLY_BREAKING", "NON_BREAKING"]).nullable(),
  changes: z.array(z.object({ description: z.string() })),
  firstSeenAt: z.string().datetime(),
  integration: z.object({ name: z.string() }),
});

export type ResponseVersion = z.infer<typeof responseVersionSchema>;

export const schemaHistoryEntrySchema = z.object({
  id: z.string().uuid(),
  integrationId: z.string().uuid(),
  version: z.number().int().positive(),
  config: z.unknown(),
  updatedAt: z.string().datetime(),
  integration: z.object({ id: z.string().uuid(), name: z.string(), provider: z.string() }),
});

export type IntegrationRecord = z.infer<typeof integrationSchema>;
export type IncidentRecord = z.infer<typeof incidentSchema>;
export type IncidentDetail = z.infer<typeof incidentDetailSchema>;
export type MemberRecord = z.infer<typeof memberSchema>;
export type InvitationRecord = z.infer<typeof invitationSchema>;
export type ApiKeyRecord = z.infer<typeof apiKeySchema>;
export type SchemaHistoryEntry = z.infer<typeof schemaHistoryEntrySchema>;
