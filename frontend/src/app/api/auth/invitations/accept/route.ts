import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  authTokenResponseSchema,
} from "@/lib/auth-contracts";
import {
  accessCookieName,
  backendApiUrl,
  getErrorMessage,
  serviceUnavailableResponse,
} from "@/lib/server-api";
import { clearAuthCookie, setAuthCookie } from "@/lib/server-auth";

const acceptInvitationSchema = z.object({
  token: z.string().regex(/^invite_[A-Za-z0-9_-]+$/),
});

export async function POST(request: Request) {
  const token = (await cookies()).get(accessCookieName)?.value;
  if (!token) {
    return NextResponse.json({ message: "Sign in before accepting this invitation." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsedInput = acceptInvitationSchema.safeParse(body);
  if (!parsedInput.success) {
    return NextResponse.json({ message: "Invitation token is invalid." }, { status: 400 });
  }

  let apiResponse: Response;
  try {
    apiResponse = await fetch(backendApiUrl("/organization/invitations/accept"), {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(parsedInput.data),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return serviceUnavailableResponse();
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
  if (apiResponse.status === 401) {
    return clearAuthCookie(
      NextResponse.json({ message: "Your session has expired. Sign in again." }, { status: 401 }),
    );
  }
  if (!apiResponse.ok) {
    return NextResponse.json(
      { message: getErrorMessage(payload) },
      { status: apiResponse.status },
    );
  }
  const parsedResponse = authTokenResponseSchema.safeParse(payload);
  if (!parsedResponse.success) {
    return NextResponse.json(
      { message: "The API returned an invalid session response." },
      { status: 502 },
    );
  }

  const { accessToken, expiresIn, ...session } = parsedResponse.data;
  return setAuthCookie(
    NextResponse.json(session, { status: apiResponse.status }),
    accessToken,
    expiresIn,
  );
}
