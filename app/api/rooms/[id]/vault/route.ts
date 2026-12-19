import type { NextRequest } from "next/server";
import { assertCsrf } from "@/lib/auth/csrf";
import { requireOwnerSession } from "@/lib/auth/session";
import { apiErrorResponse, apiOk, createRequestId } from "@/lib/http";
import { readBoundedJson } from "@/lib/http/rate-limit";
import {
  deleteOwnedRoomVault,
  getOwnedRoomVault,
  upsertOwnedRoomVault,
  vaultUpsertRequestSchema,
} from "@/lib/vault";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const requestId = createRequestId();
  try {
    const session = await requireOwnerSession();
    const { id } = await context.params;
    const vault = await getOwnedRoomVault(session.uid, id);
    return apiOk({ vault }, requestId, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error, requestId, "GET /api/rooms/[id]/vault");
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const requestId = createRequestId();
  try {
    assertCsrf(request);
    const session = await requireOwnerSession();
    const { id } = await context.params;
    const input = vaultUpsertRequestSchema.parse(await readBoundedJson(request, 16 * 1024));
    const vault = await upsertOwnedRoomVault(session.uid, id, input);
    return apiOk({ vault }, requestId, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error, requestId, "PUT /api/rooms/[id]/vault");
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const requestId = createRequestId();
  try {
    assertCsrf(request);
    const session = await requireOwnerSession();
    const { id } = await context.params;
    const result = await deleteOwnedRoomVault(session.uid, id);
    return apiOk(result, requestId, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error, requestId, "DELETE /api/rooms/[id]/vault");
  }
}
