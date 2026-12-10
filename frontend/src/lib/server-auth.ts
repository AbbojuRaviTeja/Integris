import { NextResponse } from "next/server";
import {
  authTokenResponseSchema,
  loginRequestSchema,
  registerRequestSchema,
} from "@/lib/auth-contracts";
import type { z } from "zod";
import {
  accessCookieName,
  backendApiUrl,
  getErrorMessage,
  refreshCookieName,
  serviceUnavailableResponse,
} from "@/lib/server-api";

type AuthMode = "login" | "register";

const authCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

// The refresh token is only needed by the refresh and logout routes.
const refreshCookieOptions = { ...authCookieOptions, path: "/api/auth" };

type TokenResponse = z.infer<typeof authTokenResponseSchema>;

export async function handleAuthRequest(request: Request, mode: AuthMode) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsedInput =
    mode === "register"
      ? registerRequestSchema.safeParse(body)
      : loginRequestSchema.safeParse(body);
  if (!parsedInput.success) {
    return NextResponse.json(
      { message: parsedInput.error.issues[0]?.message ?? "Invalid request." },
      { status: 400 },
    );
  }

  // The API limits wrong passwords per visitor address, so pass it along.
  const headers: Record<string, string> = { "content-type": "application/json" };
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) headers["x-forwarded-for"] = forwardedFor;

  let apiResponse: Response;
  try {
    apiResponse = await fetch(backendApiUrl(`/auth/${mode}`), {
      method: "POST",
      headers,
      body: JSON.stringify(parsedInput.data),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return serviceUnavailableResponse();
  }

  let apiPayload: unknown;
  try {
    apiPayload = await apiResponse.json();
  } catch {
    return NextResponse.json(
      { message: "The API returned an unreadable response." },
      { status: 502 },
    );
  }

  if (!apiResponse.ok) {
    const twoFactorRequired =
      typeof apiPayload === "object" && apiPayload !== null && "twoFactorRequired" in apiPayload;
    return NextResponse.json(
      { message: getErrorMessage(apiPayload), ...(twoFactorRequired ? { twoFactorRequired } : {}) },
      { status: apiResponse.status },
    );
  }

  const parsedResponse = authTokenResponseSchema.safeParse(apiPayload);
  if (!parsedResponse.success) {
    return NextResponse.json(
      { message: "The API returned an invalid authentication response." },
      { status: 502 },
    );
  }

  return sessionResponse(parsedResponse.data, apiResponse.status);
}

/** Returns the session to the browser, with both tokens kept in HttpOnly cookies. */
export function sessionResponse(tokens: TokenResponse, status: number) {
  const { accessToken, expiresIn, refreshToken, refreshExpiresIn, ...session } = tokens;
  const response = NextResponse.json(session, { status });
  response.cookies.set(accessCookieName, accessToken, {
    ...authCookieOptions,
    maxAge: expiresIn,
  });
  response.cookies.set(refreshCookieName, refreshToken, {
    ...refreshCookieOptions,
    maxAge: refreshExpiresIn,
  });
  return response;
}

export function clearAuthCookie(response: NextResponse) {
  response.cookies.set(accessCookieName, "", {
    ...authCookieOptions,
    expires: new Date(0),
    maxAge: 0,
  });
  return response;
}

export function clearSessionCookies(response: NextResponse) {
  response.cookies.set(refreshCookieName, "", {
    ...refreshCookieOptions,
    expires: new Date(0),
    maxAge: 0,
  });
  return clearAuthCookie(response);
}
