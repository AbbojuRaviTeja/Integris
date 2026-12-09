import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { authTokenResponseSchema } from "@/lib/auth-contracts";
import { backendApiUrl, refreshCookieName, serviceUnavailableResponse } from "@/lib/server-api";
import { clearSessionCookies, sessionResponse } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export async function POST() {
  const refreshToken = (await cookies()).get(refreshCookieName)?.value;
  if (!refreshToken) {
    return NextResponse.json({ message: "Authentication is required." }, { status: 401 });
  }

  let apiResponse: Response;
  try {
    apiResponse = await fetch(backendApiUrl("/auth/refresh"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return serviceUnavailableResponse();
  }

  if (apiResponse.status === 401) {
    return clearSessionCookies(
      NextResponse.json({ message: "Your session has expired. Sign in again." }, { status: 401 }),
    );
  }

  const parsed = authTokenResponseSchema.safeParse(await apiResponse.json().catch(() => null));
  if (!apiResponse.ok || !parsed.success) {
    return serviceUnavailableResponse();
  }
  return sessionResponse(parsed.data, 200);
}
