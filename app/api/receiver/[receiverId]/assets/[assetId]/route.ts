import { NextResponse, type NextRequest } from "next/server";
import { ApiError, apiErrorResponse, createRequestId } from "@/lib/http";
import { resolvePublishedReceiverAsset } from "@/lib/receiver";
import { checkReceiverVaultAccess, vaultCookieName } from "@/lib/vault";

type RouteContext = { params: Promise<{ receiverId: string; assetId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const requestId = createRequestId();
  try {
    const { receiverId, assetId } = await context.params;
    const unlockToken = request.cookies.get(vaultCookieName(receiverId))?.value ?? null;
    const { gate } = await checkReceiverVaultAccess(receiverId, unlockToken);
    if (gate.locked) {
      throw new ApiError(
        "VAULT_LOCKED",
        "Media tidak dapat diakses sebelum kado dibuka.",
        gate.reason === "time_lock" ? 423 : 403,
      );
    }
    const resolved = await resolvePublishedReceiverAsset(receiverId, assetId);
    const target = resolved.source === "public"
      ? new URL(resolved.path, request.url)
      : new URL(resolved.url);
    const response = NextResponse.redirect(target, 307);
    response.headers.set("cache-control", "private, no-store");
    response.headers.set("x-kenangin-asset", assetId);
    return response;
  } catch (error) {
    return apiErrorResponse(error, requestId, "GET /api/receiver/[receiverId]/assets/[assetId]");
  }
}
