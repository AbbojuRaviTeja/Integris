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
