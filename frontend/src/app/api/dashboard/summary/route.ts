import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { dashboardEnvironmentSchema, dashboardRangeSchema } from "@/lib/dashboard-contracts";
import {
  accessCookieName,
  backendApiUrl,
  getErrorMessage,
  serviceUnavailableResponse,
} from "@/lib/server-api";
import { clearAuthCookie } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const token = (await cookies()).get(accessCookieName)?.value;
  if (!token) {
    return NextResponse.json({ message: "Authentication is required." }, { status: 401 });
  }

  const requestUrl = new URL(request.url);
  const environment = dashboardEnvironmentSchema.safeParse(
    requestUrl.searchParams.get("environment") ?? "PRODUCTION",
  );
  const range = dashboardRangeSchema.safeParse(requestUrl.searchParams.get("range") ?? "24h");
  if (!environment.success || !range.success) {
    return NextResponse.json({ message: "Invalid dashboard filter." }, { status: 400 });
  }

  let apiResponse: Response;
  try {
    const query = new URLSearchParams({
      environment: environment.data,
      range: range.data,
    });
    apiResponse = await fetch(backendApiUrl(`/dashboard/summary?${query.toString()}`), {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return serviceUnavailableResponse();
  }

  if (apiResponse.status === 401) {
    return clearAuthCookie(
      NextResponse.json({ message: "Your session has expired. Sign in again." }, { status: 401 }),
    );
  }

  let payload: unknown;
  try {
    payload = await apiResponse.json();
  } catch {
    return NextResponse.json(
      { message: "The API returned an unreadable response." },
      { status: 502 },
    );
  }
  if (!apiResponse.ok) {
    return NextResponse.json({ message: getErrorMessage(payload) }, { status: apiResponse.status });
  }
  return NextResponse.json(payload);
}
