import { NextResponse } from "next/server";
import { backendApiUrl, getErrorMessage, serviceUnavailableResponse } from "@/lib/server-api";

/** Passes a request that needs no sign-in (forgot password, reset, verify) to the API. */
export async function forwardPublicAuth(request: Request, path: string) {
  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > 4_000) {
    return NextResponse.json({ message: "Request body is too large." }, { status: 413 });
  }
  let response: Response;
  try {
    response = await fetch(backendApiUrl(`/auth/${path}`), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return serviceUnavailableResponse();
  }
  if (response.ok) {
    return NextResponse.json({ ok: true }, { status: 200 });
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    // The message below is used instead.
  }
  return NextResponse.json({ message: getErrorMessage(payload) }, { status: response.status });
}
