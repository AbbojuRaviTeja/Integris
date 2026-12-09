import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { backendApiUrl, refreshCookieName, serviceUnavailableResponse } from "@/lib/server-api";
import { clearSessionCookies } from "@/lib/server-auth";

export async function POST() {
  const refreshToken = (await cookies()).get(refreshCookieName)?.value;
  if (refreshToken) {
    // Keep the cookies if revocation fails, so the user can retry instead of
    // believing they are signed out while the token still works.
    try {
      const apiResponse = await fetch(backendApiUrl("/auth/logout"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      });
      if (!apiResponse.ok) return serviceUnavailableResponse();
    } catch {
      return serviceUnavailableResponse();
    }
  }
  return clearSessionCookies(NextResponse.json({ ok: true }));
}
