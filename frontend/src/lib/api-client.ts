import { authSessionSchema, type AuthSession } from "@/lib/auth-contracts";
import { authFetch } from "@/lib/auth-fetch";
import { dashboardSummarySchema, type DashboardSummary } from "@/lib/dashboard-contracts";

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

async function readJsonResponse(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new ApiRequestError("The API returned an unreadable response.", response.status);
  }
}

function messageFrom(payload: unknown): string {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "message" in payload &&
    typeof payload.message === "string"
  ) {
    return payload.message;
  }
  return "The API request could not be completed.";
}

export async function fetchAuthSession(): Promise<AuthSession> {
  const response = await authFetch("/api/auth/session", { cache: "no-store" });
  const payload = await readJsonResponse(response);
  if (!response.ok) {
    throw new ApiRequestError(messageFrom(payload), response.status);
  }
  return authSessionSchema.parse(payload);
}

export async function fetchDashboardSummary(
  environment: string,
  range: string,
): Promise<DashboardSummary> {
  const params = new URLSearchParams({ environment, range });
  const response = await authFetch(`/api/dashboard/summary?${params.toString()}`, {
    cache: "no-store",
  });
  const payload = await readJsonResponse(response);
  if (!response.ok) {
    throw new ApiRequestError(messageFrom(payload), response.status);
  }
  return dashboardSummarySchema.parse(payload);
}
