import { ApiRequestError } from "@/lib/api-client";
import { authSessionSchema } from "@/lib/auth-contracts";
import { authFetch } from "@/lib/auth-fetch";
import {
  apiKeySchema,
  createdApiKeySchema,
  createdInvitationSchema,
  detectionSettingsSchema,
  failedBatchSchema,
  incidentDetailSchema,
  incidentSchema,
  integrationSchema,
  invitationSchema,
  memberSchema,
  organizationSchema,
  profileSchema,
  providerSchema,
  responseVersionSchema,
  schemaHistoryEntrySchema,
  type ApiKeyRecord,
  type DetectionSettings,
  type IncidentStage,
  type IncidentDetail,
  type IncidentRecord,
  type IntegrationRecord,
  type InvitationRecord,
  type MemberRecord,
  type SchemaHistoryEntry,
} from "@/lib/product-contracts";
import { z } from "zod";

export async function requestProduct(path: string, init?: RequestInit): Promise<unknown> {
  const response = await authFetch(`/api/product/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (response.status === 204) {
    return undefined;
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiRequestError("The API returned an unreadable response.", response.status);
  }
  if (!response.ok) {
    const message =
      typeof payload === "object" &&
      payload !== null &&
      "message" in payload &&
      typeof payload.message === "string"
        ? payload.message
        : "The API request could not be completed.";
    throw new ApiRequestError(message, response.status);
  }
  return payload;
}

export function parseResponse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ApiRequestError("The API returned a response with an invalid shape.", 502);
  }
  return parsed.data;
}

export async function fetchIntegrations(): Promise<IntegrationRecord[]> {
  return parseResponse(
    integrationSchema.array(),
    await requestProduct("integrations"),
  );
}

export async function fetchProviders() {
  return parseResponse(providerSchema.array(), await requestProduct("integrations/providers"));
}

export async function fetchIntegration(id: string): Promise<IntegrationRecord> {
  return parseResponse(integrationSchema, await requestProduct(`integrations/${id}`));
}

export async function createIntegration(input: {
  name: string;
  provider: string;
  environment: "DEVELOPMENT" | "STAGING" | "PRODUCTION";
}) {
  return parseResponse(
    integrationSchema,
    await requestProduct("integrations", { method: "POST", body: JSON.stringify(input) }),
  );
}

export async function updateIntegration(
  id: string,
  input: Partial<{
    name: string;
    provider: string;
    environment: "DEVELOPMENT" | "STAGING" | "PRODUCTION";
    monitoringEnabled: boolean;
  }>,
) {
  return parseResponse(
    integrationSchema,
    await requestProduct(`integrations/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  );
}

export async function deleteIntegration(id: string): Promise<void> {
  await requestProduct(`integrations/${id}`, { method: "DELETE" });
}

export async function createIntegrationEndpoint(
  integrationId: string,
  input: { method: string; path: string; expectedStatus: number },
) {
  return requestProduct(`integrations/${integrationId}/endpoints`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateIntegrationEndpoint(
  integrationId: string,
  endpointId: string,
  input: { enabled: boolean },
) {
  return requestProduct(`integrations/${integrationId}/endpoints/${endpointId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function deleteIntegrationEndpoint(integrationId: string, endpointId: string) {
  await requestProduct(`integrations/${integrationId}/endpoints/${endpointId}`, {
    method: "DELETE",
  });
}

export async function fetchIncidents(): Promise<IncidentRecord[]> {
  return parseResponse(incidentSchema.array(), await requestProduct("incidents"));
}

export async function fetchIncident(id: string): Promise<IncidentDetail> {
  return parseResponse(incidentDetailSchema, await requestProduct(`incidents/${id}`));
}

export async function updateIncidentStatus(
  id: string,
  status: IncidentStage,
) {
  return requestProduct(`incidents/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export async function fetchTwoFactor() {
  return parseResponse(
    z.object({ enabled: z.boolean(), recoveryCodesLeft: z.number() }),
    await requestProduct("auth/two-factor"),
  );
}

export async function setupTwoFactor(password: string) {
  return parseResponse(
    z.object({ secret: z.string(), otpauthUrl: z.string() }),
    await requestProduct("auth/two-factor/setup", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  );
}

export async function enableTwoFactor(code: string) {
  return parseResponse(
    z.object({ recoveryCodes: z.array(z.string()) }),
    await requestProduct("auth/two-factor/enable", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),
  );
}

export async function disableTwoFactor(password: string, code: string) {
  await requestProduct("auth/two-factor/disable", {
    method: "POST",
    body: JSON.stringify({ password, code }),
  });
}

export async function fetchOrganization() {
  return parseResponse(organizationSchema, await requestProduct("organization"));
}

export async function updateOrganization(input: { name: string; slug: string }) {
  return parseResponse(
    organizationSchema,
    await requestProduct("organization", { method: "PATCH", body: JSON.stringify(input) }),
  );
}

export async function fetchMembers(): Promise<MemberRecord[]> {
  return parseResponse(memberSchema.array(), await requestProduct("organization/members"));
}

export async function updateMemberRole(id: string, role: "ADMIN" | "DEVELOPER" | "VIEWER") {
  return requestProduct(`organization/members/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ role }),
  });
}

export async function removeMember(id: string) {
  await requestProduct(`organization/members/${id}`, { method: "DELETE" });
}

export async function fetchInvitations(): Promise<InvitationRecord[]> {
  return parseResponse(invitationSchema.array(), await requestProduct("organization/invitations"));
}

export async function createInvitation(input: { email: string; role: "ADMIN" | "DEVELOPER" | "VIEWER" }) {
  return parseResponse(
    createdInvitationSchema,
    await requestProduct("organization/invitations", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  );
}

export async function revokeInvitation(id: string) {
  await requestProduct(`organization/invitations/${id}`, { method: "DELETE" });
}

export async function acceptInvitation(token: string) {
  const response = await authFetch("/api/auth/invitations/accept", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
    cache: "no-store",
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiRequestError("The invitation service returned an unreadable response.", response.status);
  }
  if (!response.ok) {
    const message =
      typeof payload === "object" && payload !== null && "message" in payload && typeof payload.message === "string"
        ? payload.message
        : "The invitation could not be accepted.";
    throw new ApiRequestError(message, response.status);
  }
  return parseResponse(authSessionSchema, payload);
}

export async function fetchProfile() {
  return parseResponse(profileSchema, await requestProduct("profile"));
}

export async function updateProfile(input: { name: string; email: string }) {
  return parseResponse(
    profileSchema,
    await requestProduct("profile", { method: "PATCH", body: JSON.stringify(input) }),
  );
}

export async function fetchApiKeys(): Promise<ApiKeyRecord[]> {
  return parseResponse(apiKeySchema.array(), await requestProduct("api-keys"));
}

export async function createApiKey(input: {
  name: string;
  scopes: string[];
  expiresInDays?: 30 | 90;
}) {
  return parseResponse(
    createdApiKeySchema,
    await requestProduct("api-keys", { method: "POST", body: JSON.stringify(input) }),
  );
}

export async function rotateApiKey(id: string) {
  return parseResponse(
    createdApiKeySchema,
    await requestProduct(`api-keys/${id}/rotate`, { method: "POST" }),
  );
}

export async function revokeApiKey(id: string) {
  await requestProduct(`api-keys/${id}`, { method: "DELETE" });
}

export async function fetchFailedBatches() {
  return parseResponse(failedBatchSchema.array(), await requestProduct("failed-events"));
}

export async function replayFailedBatch(id: string) {
  await requestProduct(`failed-events/${id}/replay`, { method: "POST" });
}

export async function fetchDetectionSettings(integrationId: string) {
  return parseResponse(
    z.object({ settings: detectionSettingsSchema }),
    await requestProduct(`integrations/${integrationId}/detection`),
  ).settings;
}

export async function saveDetectionSettings(integrationId: string, settings: DetectionSettings) {
  await requestProduct(`integrations/${integrationId}/detection`, {
    method: "PUT",
    body: JSON.stringify(settings),
  });
}

export async function saveExpectedResponse(
  integrationId: string,
  expected: { operation: string; endpoint?: string; example: unknown },
) {
  await requestProduct(`integrations/${integrationId}/expected-response`, {
    method: "PUT",
    body: JSON.stringify(expected),
  });
}

export async function removeExpectedResponse(integrationId: string, versionId: string) {
  await requestProduct(`integrations/${integrationId}/expected-response/${versionId}`, {
    method: "DELETE",
  });
}

export async function fetchResponseVersions() {
  return parseResponse(responseVersionSchema.array(), await requestProduct("response-schemas"));
}

export async function fetchSchemaHistory(): Promise<SchemaHistoryEntry[]> {
  return parseResponse(schemaHistoryEntrySchema.array(), await requestProduct("schema-history"));
}

export async function changePassword(currentPassword: string, newPassword: string) {
  await requestProduct("auth/change-password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function signOutEverywhere() {
  await requestProduct("auth/logout-all", { method: "POST", body: JSON.stringify({}) });
}

export async function resendVerification() {
  await requestProduct("auth/resend-verification", { method: "POST", body: JSON.stringify({}) });
}

export async function deleteWorkspace(password: string, confirmName: string) {
  await requestProduct("organization", {
    method: "DELETE",
    body: JSON.stringify({ password, confirmName }),
  });
}

const auditEntrySchema = z.object({
  id: z.string(),
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string().nullable(),
  details: z.record(z.string(), z.unknown()).nullable(),
  ipAddress: z.string().nullable(),
  timestamp: z.string(),
  actor: z.object({ name: z.string(), email: z.string() }).nullable(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

export async function fetchAuditLog(before?: string) {
  const query = before ? `?before=${encodeURIComponent(before)}&limit=50` : "?limit=50";
  return parseResponse(z.array(auditEntrySchema), await requestProduct(`audit-logs${query}`));
}

const channelSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(["SLACK", "EMAIL", "WEBHOOK"]),
  name: z.string(),
  destination: z.string(),
  events: z.array(z.string()),
  minSeverity: z.string().nullable(),
  enabled: z.boolean(),
  createdAt: z.string(),
  signingSecret: z.string().optional(),
});
export type NotificationChannel = z.infer<typeof channelSchema>;

const deliverySchema = z.object({
  id: z.string(),
  channel: z.string(),
  type: z.string(),
  incidentId: z.string(),
  event: z.string(),
  status: z.enum(["PENDING", "SENT", "FAILED"]),
  attempts: z.number(),
  lastError: z.string().nullable(),
  responseStatus: z.number().nullable(),
  createdAt: z.string(),
  sentAt: z.string().nullable(),
});
export type NotificationDelivery = z.infer<typeof deliverySchema>;

export async function fetchChannels() {
  return parseResponse(z.array(channelSchema), await requestProduct("notification-channels"));
}

export async function createChannel(input: {
  type: "SLACK" | "EMAIL" | "WEBHOOK";
  name: string;
  target: string;
  minSeverity?: string;
}) {
  return parseResponse(
    channelSchema,
    await requestProduct("notification-channels", { method: "POST", body: JSON.stringify(input) }),
  );
}

export async function setChannelEnabled(id: string, enabled: boolean) {
  await requestProduct(`notification-channels/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ enabled }),
  });
}

export async function deleteChannel(id: string) {
  await requestProduct(`notification-channels/${id}`, { method: "DELETE" });
}

export async function testChannel(id: string) {
  return parseResponse(
    z.object({ ok: z.boolean(), error: z.string().optional() }),
    await requestProduct(`notification-channels/${id}/test`, { method: "POST", body: JSON.stringify({}) }),
  );
}

export async function fetchDeliveries() {
  return parseResponse(z.array(deliverySchema), await requestProduct("notification-deliveries"));
}

const usageSchema = z.object({ used: z.number(), limit: z.number().nullable() });
const billingSchema = z.object({
  plan: z.string(),
  planLabel: z.string(),
  subscriptionStatus: z.string().nullable(),
  currentPeriodEnd: z.string().nullable(),
  billingConfigured: z.boolean(),
  hasCustomer: z.boolean(),
  period: z.string(),
  usage: z.object({
    events: usageSchema,
    integrations: usageSchema,
    members: usageSchema,
    notificationChannels: usageSchema,
  }),
  available: z.array(
    z.object({
      plan: z.string(),
      label: z.string(),
      eventsPerMonth: z.number().nullable(),
      integrations: z.number().nullable(),
      members: z.number().nullable(),
      purchasable: z.boolean(),
    }),
  ),
});
export type BillingOverview = z.infer<typeof billingSchema>;

export async function fetchBilling() {
  return parseResponse(billingSchema, await requestProduct("billing"));
}

export async function startCheckout(plan: string) {
  return parseResponse(
    z.object({ url: z.string().url() }),
    await requestProduct("billing/checkout", { method: "POST", body: JSON.stringify({ plan }) }),
  );
}

export async function openBillingPortal() {
  return parseResponse(
    z.object({ url: z.string().url() }),
    await requestProduct("billing/portal", { method: "POST", body: JSON.stringify({}) }),
  );
}

const trackerSchema = z.object({
  provider: z.enum(["GITHUB", "JIRA"]),
  project: z.string(),
  baseUrl: z.string().nullable(),
  accountEmail: z.string().nullable(),
});
export type IssueTracker = z.infer<typeof trackerSchema>;

export async function fetchTrackers() {
  return parseResponse(z.array(trackerSchema), await requestProduct("issue-trackers"));
}

export async function connectTracker(
  provider: "github" | "jira",
  input: { project: string; token: string; baseUrl?: string; accountEmail?: string },
) {
  await requestProduct(`issue-trackers/${provider}`, { method: "PUT", body: JSON.stringify(input) });
}

export async function disconnectTracker(provider: "github" | "jira") {
  await requestProduct(`issue-trackers/${provider}`, { method: "DELETE" });
}

const issueLinkSchema = z.object({ provider: z.enum(["GITHUB", "JIRA"]), externalId: z.string(), url: z.string() });

export async function fetchIssueLinks(incidentId: string) {
  return parseResponse(z.array(issueLinkSchema), await requestProduct(`incidents/${incidentId}/issues`));
}

export async function createIssue(incidentId: string, provider: "GITHUB" | "JIRA") {
  return parseResponse(
    z.object({ created: z.boolean(), externalId: z.string(), url: z.string() }),
    await requestProduct(`incidents/${incidentId}/issues`, { method: "POST", body: JSON.stringify({ provider }) }),
  );
}
