import { createHmac } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getShopeeEnvironmentConfig, getShopeeShopTokenDocumentId, type ShopeeEnvironment } from "@/modules/omnichannel/shopee/config";

export const runtime = "nodejs";
const CANCEL_PATH = "/api/v2/order/cancel_order";
type ShopeeError = Error & { shopeeError?: string; shopeeMessage?: string; requestId?: string };

function sign(partnerId: string, path: string, timestamp: number, partnerKey: string, accessToken?: string, shopId?: string) {
  return createHmac("sha256", partnerKey).update(`${partnerId}${path}${timestamp}${accessToken ?? ""}${shopId ?? ""}`).digest("hex");
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { shopId?: unknown; environment?: unknown; action?: unknown; orderSns?: unknown; cancelReason?: unknown } | null;
  if (!body) return Response.json({ error: "invalid_request_body" }, { status: 400 });
  const environment: ShopeeEnvironment = body.environment === "live" ? "live" : "sandbox";
  const config = getShopeeEnvironmentConfig(environment);
  if (!config) return Response.json({ error: "shopee_setup_incomplete" }, { status: 503 });
  if (body.action !== "cancel") return Response.json({ error: "unsupported_order_action" }, { status: 400 });
  const shopId = typeof body.shopId === "string" && /^\d+$/.test(body.shopId) ? Number(body.shopId) : NaN;
  const orderSns = Array.isArray(body.orderSns) ? body.orderSns.filter((value): value is string => typeof value === "string" && value.length > 0) : [];
  const allowedReasons = ["OUT_OF_STOCK", "UNDELIVERABLE_AREA"];
  const cancelReason = typeof body.cancelReason === "string" ? body.cancelReason : "";
  if (!Number.isSafeInteger(shopId) || orderSns.length < 1 || orderSns.length > 20 || orderSns.some((orderSn) => orderSn.length > 64)
    || !allowedReasons.includes(cancelReason) || new Set(orderSns).size !== orderSns.length) {
    return Response.json({ error: "invalid_bulk_cancel_request" }, { status: 400 });
  }
  const authorization = request.headers.get("authorization") ?? "";
  const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!idToken) return Response.json({ error: "unauthorized" }, { status: 401 });

  try {
    const identity = await verifyFirebaseIdToken(idToken);
    const db = getAdminDb();
    const userSnapshot = await db.collection("users").doc(identity.uid).get();
    const user = userSnapshot.data();
    if (!userSnapshot.exists || user?.status !== "active" || typeof user.companyId !== "string" || !user.companyId) {
      return Response.json({ error: "workspace_unavailable" }, { status: 403 });
    }
    const tokenRef = db.collection("omnichannel_shopee_tokens").doc(getShopeeShopTokenDocumentId(user.companyId, shopId, environment));
    const tokenSnapshot = await tokenRef.get();
    if (!tokenSnapshot.exists) return Response.json({ error: "shop_not_connected" }, { status: 404 });
    let token = tokenSnapshot.data() as { companyId: string; shopId: number; environment?: ShopeeEnvironment; accessToken: string; refreshToken: string; accessTokenExpiresAt?: Timestamp };
    if (token.companyId !== user.companyId || token.shopId !== shopId || (token.environment ?? "sandbox") !== environment || !token.accessToken || !token.refreshToken) {
      return Response.json({ error: "shop_not_connected" }, { status: 404 });
    }
    const apiConfig = config;

    async function refreshToken() {
      const refreshPath = "/api/v2/auth/access_token/get";
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(refreshPath, apiConfig.apiHost);
      url.searchParams.set("partner_id", apiConfig.partnerId);
      url.searchParams.set("timestamp", String(timestamp));
      url.searchParams.set("sign", sign(apiConfig.partnerId, refreshPath, timestamp, apiConfig.partnerKey));
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ partner_id: Number(apiConfig.partnerId), shop_id: shopId, refresh_token: token.refreshToken }),
        cache: "no-store", signal: AbortSignal.timeout(12_000) });
      const data = await response.json().catch(() => null) as { access_token?: unknown; refresh_token?: unknown; expire_in?: unknown; refresh_token_expire_in?: unknown } | null;
      if (!response.ok || typeof data?.access_token !== "string" || typeof data.refresh_token !== "string") throw new Error("shopee_refresh_failed");
      token = { ...token, accessToken: data.access_token, refreshToken: data.refresh_token,
        accessTokenExpiresAt: Timestamp.fromMillis(Date.now() + (typeof data.expire_in === "number" ? data.expire_in : 14_400) * 1000) };
      await tokenRef.set({ accessToken: token.accessToken, refreshToken: token.refreshToken, accessTokenExpiresAt: token.accessTokenExpiresAt,
        ...(typeof data.refresh_token_expire_in === "number" ? { refreshTokenExpiresAt: Timestamp.fromMillis(Date.now() + data.refresh_token_expire_in * 1000) } : {}), updatedAt: Timestamp.now() }, { merge: true });
    }
    async function cancel(orderSn: string) {
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(CANCEL_PATH, apiConfig.apiHost);
      url.searchParams.set("partner_id", apiConfig.partnerId);
      url.searchParams.set("timestamp", String(timestamp));
      url.searchParams.set("access_token", token.accessToken);
      url.searchParams.set("shop_id", String(shopId));
      url.searchParams.set("sign", sign(apiConfig.partnerId, CANCEL_PATH, timestamp, apiConfig.partnerKey, token.accessToken, String(shopId)));
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_sn: orderSn, cancel_reason: cancelReason }), cache: "no-store", signal: AbortSignal.timeout(12_000) });
      const data = await response.json().catch(() => null) as { error?: string; message?: string; request_id?: string } | null;
      if (!response.ok || !data || data.error) {
        const error = new Error("shopee_cancel_failed") as ShopeeError;
        error.shopeeError = data?.error; error.shopeeMessage = data?.message?.slice(0, 180); error.requestId = data?.request_id;
        throw error;
      }
    }

    if (token.accessTokenExpiresAt?.toMillis && token.accessTokenExpiresAt.toMillis() < Date.now() + 90_000) await refreshToken();
    const results: Array<{ orderSn: string; success: boolean; error?: string; requestId?: string }> = [];
    for (const orderSn of orderSns) {
      try {
        try { await cancel(orderSn); }
        catch (error) {
          const code = error && typeof error === "object" && "shopeeError" in error ? String(error.shopeeError ?? "").toLowerCase() : "";
          if (!["invalid_access_token", "invalid_acceess_token", "error_auth"].includes(code)) throw error;
          await refreshToken();
          await cancel(orderSn);
        }
        results.push({ orderSn, success: true });
      }
      catch (error) {
        const apiError = error as ShopeeError;
        if (error instanceof Error && error.message === "shopee_refresh_failed") return Response.json({ error: "shopee_refresh_failed", results }, { status: 502 });
        const code = apiError.shopeeError ?? (error instanceof Error ? error.message : "cancel_failed");
        results.push({ orderSn, success: false, error: `${code}${apiError.shopeeMessage ? `: ${apiError.shopeeMessage}` : ""}`, ...(apiError.requestId ? { requestId: apiError.requestId } : {}) });
      }
    }
    return Response.json({ results, successCount: results.filter((result) => result.success).length,
      failureCount: results.filter((result) => !result.success).length }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const apiError = error as ShopeeError;
    return Response.json({ error: error instanceof Error ? error.message : "order_action_failed",
      ...(apiError.shopeeError ? { shopeeError: apiError.shopeeError } : {}), ...(apiError.shopeeMessage ? { shopeeMessage: apiError.shopeeMessage } : {}),
      ...(apiError.requestId ? { requestId: apiError.requestId } : {}) }, { status: 502 });
  }
}
