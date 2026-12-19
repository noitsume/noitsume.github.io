import type { NextRequest } from "next/server";
import { assertSameOrigin } from "@/lib/auth/csrf";
import { apiErrorResponse, apiOk, createRequestId } from "@/lib/http";
import { consumeRateLimit, publicRequestKey, readBoundedJson } from "@/lib/http/rate-limit";
import {
  vaultCookieOptions,
  vaultUnlockRequestSchema,
  verifyAndUnlockReceiverVault,
} from "@/lib/vault";

type RouteContext = { params: Promise<{ receiverId: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const requestId = createRequestId();
  try {
    assertSameOrigin(request);
    const { receiverId } = await context.params;
    await consumeRateLimit(publicRequestKey(request, "vault-unlock:" + receiverId), 10, 15 * 60 * 1000);
    const input = vaultUnlockRequestSchema.parse(await readBoundedJson(request, 2048));
    const result = await verifyAndUnlockReceiverVault(receiverId, input.passcode);

    const response = apiOk({ unlocked: result.unlocked }, requestId, {
      headers: { "cache-control": "no-store" },
    });
    if (result.token) {
      response.cookies.set(result.cookieName, result.token, vaultCookieOptions());
    }
    return response;
  } catch (error) {
    return apiErrorResponse(error, requestId, "POST /api/receiver/[receiverId]/unlock");
  }
}
