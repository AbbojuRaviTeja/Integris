import { forwardPublicAuth } from "@/lib/public-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return forwardPublicAuth(request, "forgot-password");
}
