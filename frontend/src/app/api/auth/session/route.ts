import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { authSessionSchema } from "@/lib/auth-contracts";
import {
  accessCookieName,
  backendApiUrl,
  getErrorMessage,
  serviceUnavailableResponse,
} from "@/lib/server-api";
import { clearAuthCookie } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const token = (await cookies()).get(accessCookieName)?.value;
  if (!token) {
    return NextResponse.json({ message: "Authentication is required." }, { status: 401 });
  }

  let apiResponse: Response;
  try {
    apiResponse = await fetch(backendApiUrl("/auth/me"), {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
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
  const parsed = authSessionSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { message: "The API returned an invalid session response." },
      { status: 502 },
    );
  }
  return NextResponse.json(parsed.data);
}
