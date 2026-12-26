import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  accessCookieName,
  backendApiUrl,
  getErrorMessage,
  serviceUnavailableResponse,
} from "@/lib/server-api";
import { clearAuthCookie, clearSessionCookies } from "@/lib/server-auth";

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const routes: Record<string, RegExp[]> = {
  GET: [
    /^integrations$/,
    /^integrations\/providers$/,
    new RegExp(`^integrations/${uuid}$`),
    new RegExp(`^integrations/${uuid}/detection$`),
    /^incidents$/,
    new RegExp(`^incidents/${uuid}$`),
    /^organization$/,
    /^organization\/members$/,
    /^organization\/invitations$/,
    /^profile$/,
    /^api-keys$/,
    /^schema-history$/,
    /^response-schemas$/,
    /^failed-events$/,
    /^analytics\/(overview|errors|latency|providers|endpoints|request-volume)$/,
    /^auth\/two-factor$/,
    /^audit-logs$/,
    /^billing$/,
    /^issue-trackers$/,
    new RegExp(`^incidents/${uuid}/issues$`),
    /^notification-channels$/,
    /^notification-deliveries$/,
  ],
  POST: [
    /^auth\/two-factor\/(setup|enable|disable)$/,
    /^auth\/(resend-verification|change-password|logout-all)$/,
    /^integrations$/,
    new RegExp(`^integrations/${uuid}/endpoints$`),
    /^organization\/invitations$/,
    /^api-keys$/,
    /^notification-channels$/,
    /^billing\/(checkout|portal)$/,
    new RegExp(`^incidents/${uuid}/issues$`),
    /^organization\/transfer-ownership$/,
    new RegExp(`^notification-channels/${uuid}/test$`),
    new RegExp(`^api-keys/${uuid}/rotate$`),
    new RegExp(`^failed-events/${uuid}/replay$`),
  ],
  PUT: [
    /^issue-trackers\/(github|jira)$/,
    new RegExp(`^integrations/${uuid}/detection$`),
    new RegExp(`^integrations/${uuid}/expected-response$`),
  ],
  PATCH: [
    /^organization$/,
    /^profile$/,
    new RegExp(`^notification-channels/${uuid}$`),
    new RegExp(`^integrations/${uuid}$`),
    new RegExp(`^integrations/${uuid}/endpoints/${uuid}$`),
    new RegExp(`^incidents/${uuid}$`),
    new RegExp(`^organization/members/${uuid}$`),
  ],
  DELETE: [
    /^issue-trackers\/(github|jira)$/,
    /^organization$/,
    new RegExp(`^integrations/${uuid}$`),
    new RegExp(`^integrations/${uuid}/expected-response/${uuid}$`),
    new RegExp(`^integrations/${uuid}/endpoints/${uuid}$`),
    new RegExp(`^organization/members/${uuid}$`),
    new RegExp(`^organization/invitations/${uuid}$`),
    new RegExp(`^api-keys/${uuid}$`),
    new RegExp(`^notification-channels/${uuid}$`),
  ],
};

async function handleProductRequest(
  request: Request,
  segments: string[],
): Promise<NextResponse> {
  const path = segments.join("/");
  if (!routes[request.method]?.some((pattern) => pattern.test(path))) {
    return NextResponse.json({ message: "Product API route not found." }, { status: 404 });
  }
  const token = (await cookies()).get(accessCookieName)?.value;
  if (!token) {
    return NextResponse.json({ message: "Authentication is required." }, { status: 401 });
  }

  let body: string | undefined;
  if (request.method !== "GET" && (request.method !== "DELETE" || path === "organization")) {
    body = await request.text();
    if (new TextEncoder().encode(body).byteLength > 256_000) {
      return NextResponse.json({ message: "Request body is too large." }, { status: 413 });
    }
  }

  let apiResponse: Response;
  try {
    apiResponse = await fetch(
      backendApiUrl(`/${path}${new URL(request.url).search}`),
      {
        method: request.method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body }),
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch {
    return serviceUnavailableResponse();
  }

  if (apiResponse.status === 401) {
    return clearAuthCookie(
      NextResponse.json({ message: "Your session has expired. Sign in again." }, { status: 401 }),
    );
  }
  if (apiResponse.status === 204) {
    // These end every sign-in of the user, so the browser's own cookies are useless now.
    if (
      request.method !== "GET" &&
      /^(auth\/(change-password|logout-all)|organization)$/.test(path)
    ) {
      return clearSessionCookies(new NextResponse(null, { status: 204 }));
    }
    return new NextResponse(null, { status: 204 });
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
    return NextResponse.json(
      { message: getErrorMessage(payload) },
      { status: apiResponse.status },
    );
  }
  return NextResponse.json(payload, { status: apiResponse.status });
}

type RouteContext = { params: Promise<{ segments: string[] }> };

export async function GET(request: Request, context: RouteContext) {
  return handleProductRequest(request, (await context.params).segments);
}

export async function POST(request: Request, context: RouteContext) {
  return handleProductRequest(request, (await context.params).segments);
}

export async function PUT(request: Request, context: RouteContext) {
  return handleProductRequest(request, (await context.params).segments);
}

export async function PATCH(request: Request, context: RouteContext) {
  return handleProductRequest(request, (await context.params).segments);
}

export async function DELETE(request: Request, context: RouteContext) {
  return handleProductRequest(request, (await context.params).segments);
}
