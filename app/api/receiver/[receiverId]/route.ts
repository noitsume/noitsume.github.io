import { NextResponse, type NextRequest } from "next/server";
import { apiErrorResponse, apiOk, createRequestId } from "@/lib/http";
import { checkReceiverVaultAccess, vaultCookieName } from "@/lib/vault";

type RouteContext = { params: Promise<{ receiverId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const requestId = createRequestId();
  try {
    const { receiverId } = await context.params;
    const unlockToken = request.cookies.get(vaultCookieName(receiverId))?.value ?? null;
    const { manifest, gate } = await checkReceiverVaultAccess(receiverId, unlockToken);

    if (gate.locked) {
      return NextResponse.json(
        {
          ok: false,
          error: { code: "VAULT_LOCKED", message: "Kado kenangan ini masih terkunci." },
          data: { gate },
          requestId,
        },
        {
          status: gate.reason === "time_lock" ? 423 : 403,
          headers: { "cache-control": "no-store" },
        },
      );
    }

    return apiOk({ manifest }, requestId, {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return apiErrorResponse(error, requestId, "GET /api/receiver/[receiverId]");
  }
}
