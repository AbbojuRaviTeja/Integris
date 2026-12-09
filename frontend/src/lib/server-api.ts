import { NextResponse } from "next/server";

export const accessCookieName = "integris_access";
export const refreshCookieName = "integris_refresh";

export function backendApiUrl(path: string): string {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
  return `${baseUrl.replace(/\/$/, "")}/v1${path}`;
}

export function getErrorMessage(payload: unknown): string {
  if (typeof payload === "object" && payload !== null && "message" in payload) {
    const message = payload.message;
    if (typeof message === "string") return message;
    if (Array.isArray(message) && message.every((item) => typeof item === "string")) {
      return message.join(" ");
    }
  }
  return "The API request could not be completed.";
}

export function serviceUnavailableResponse() {
  return NextResponse.json(
    { message: "The Integris API is unavailable. Try again shortly." },
    { status: 502 },
  );
}
