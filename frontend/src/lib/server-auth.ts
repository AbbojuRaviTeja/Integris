import { NextResponse } from "next/server";
import {
  authTokenResponseSchema,
  loginRequestSchema,
  registerRequestSchema,
} from "@/lib/auth-contracts";
import {
  accessCookieName,
  backendApiUrl,
  getErrorMessage,
  serviceUnavailableResponse,
} from "@/lib/server-api";

type AuthMode = "login" | "register";

const authCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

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

  let apiResponse: Response;
  try {
    apiResponse = await fetch(backendApiUrl(`/auth/${mode}`), {
      method: "POST",
      headers: { "content-type": "application/json" },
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
    return NextResponse.json(
      { message: getErrorMessage(apiPayload) },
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

  const { accessToken, expiresIn, ...session } = parsedResponse.data;
  const response = NextResponse.json(session, { status: apiResponse.status });
  return setAuthCookie(response, accessToken, expiresIn);
}

export function setAuthCookie(response: NextResponse, accessToken: string, expiresIn: number) {
  response.cookies.set(accessCookieName, accessToken, {
    ...authCookieOptions,
    maxAge: expiresIn,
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
