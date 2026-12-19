import { createHmac } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getShopeeEnvironmentConfig, getShopeeShopTokenDocumentId, type ShopeeEnvironment } from "@/modules/omnichannel/shopee/config";

export const runtime = "nodejs";
type Token = { companyId: string; shopId: number; environment?: ShopeeEnvironment; accessToken: string; refreshToken: string; accessTokenExpiresAt?: Timestamp };
type ApiError = Error & { shopeeError?: string; shopeeMessage?: string; requestId?: string };
const pathFor = (action: string) => action === "list" ? "/api/v2/discount/get_discount_list"
  : action === "create" ? "/api/v2/discount/add_discount"
    : action === "add_item" ? "/api/v2/discount/add_discount_item"
      : action === "flash_list" ? "/api/v2/shop_flash_sale/get_shop_flash_sale_list" : "";
function sign(partnerId: string, path: string, timestamp: number, key: string, accessToken = "", shopId = "") {
  return createHmac("sha256", key).update(`${partnerId}${path}${timestamp}${accessToken}${shopId}`).digest("hex");
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "invalid_request_body" }, { status: 400 });
  const environment: ShopeeEnvironment = body.environment === "live" ? "live" : "sandbox";
  const config = getShopeeEnvironmentConfig(environment);
  if (!config) return Response.json({ error: "shopee_setup_incomplete" }, { status: 503 });
  const apiConfig = config;
  const action = typeof body.action === "string" ? body.action : "";
  const path = pathFor(action);
  if (!path) return Response.json({ error: "unsupported_promotion_action" }, { status: 400 });
  const shopId = typeof body.shopId === "string" && /^\d+$/.test(body.shopId) ? Number(body.shopId) : NaN;
  if (!Number.isSafeInteger(shopId)) return Response.json({ error: "invalid_shop" }, { status: 400 });
  const authorization = request.headers.get("authorization") ?? "";
  const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!idToken) return Response.json({ error: "unauthorized" }, { status: 401 });

  let payload: Record<string, unknown> = {};
  const method = action === "list" || action === "flash_list" ? "GET" : "POST";
  if (action === "list") {
    const pageNo = Number(body.pageNo ?? 1);
    const pageSize = Number(body.pageSize ?? 50);
    if (!Number.isSafeInteger(pageNo) || pageNo < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) return Response.json({ error: "invalid_pagination" }, { status: 400 });
    payload = { discount_status: "all", page_no: pageNo, page_size: pageSize };
  } else if (action === "flash_list") {
    const offset = Number(body.offset ?? 0);
    const limit = Number(body.limit ?? 50);
    const type = Number(body.type ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || ![0, 1, 2, 3].includes(type)) {
      return Response.json({ error: "invalid_flash_sale_pagination" }, { status: 400 });
    }
    payload = { type, offset, limit };
  } else if (action === "create") {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const startTime = Number(body.startTime);
    const endTime = Number(body.endTime);
    if (!name || name.length > 100 || !Number.isSafeInteger(startTime) || !Number.isSafeInteger(endTime)
      || startTime < Math.floor(Date.now() / 1000) + 3600 || endTime <= startTime || endTime - startTime > 180 * 24 * 3600) {
      return Response.json({ error: "invalid_discount_schedule" }, { status: 400 });
    }
    payload = { discount_name: name, start_time: startTime, end_time: endTime };
  } else {
    const discountId = String(body.discountId ?? "");
    const itemId = String(body.itemId ?? "");
    const modelId = body.modelId === undefined || body.modelId === "" ? "" : String(body.modelId);
    const promotionPrice = Number(body.promotionPrice);
    const purchaseLimit = Number(body.purchaseLimit ?? 0);
    if (!/^\d+$/.test(discountId) || !/^\d+$/.test(itemId) || (modelId && !/^\d+$/.test(modelId)) || !Number.isFinite(promotionPrice) || promotionPrice <= 0
      || !Number.isSafeInteger(purchaseLimit) || purchaseLimit < 0) return Response.json({ error: "invalid_discount_item" }, { status: 400 });
    payload = { discount_id: Number(discountId), item_list: [{ item_id: Number(itemId), ...(modelId
      ? { model_list: [{ model_id: Number(modelId), model_promotion_price: promotionPrice }] }
      : { item_promotion_price: promotionPrice }), ...(purchaseLimit ? { purchase_limit: purchaseLimit } : {}) }] };
  }

  try {
    const identity = await verifyFirebaseIdToken(idToken);
    const db = getAdminDb();
    const userSnapshot = await db.collection("users").doc(identity.uid).get();
    const user = userSnapshot.data();
    if (!userSnapshot.exists || user?.status !== "active" || typeof user.companyId !== "string" || !user.companyId) return Response.json({ error: "workspace_unavailable" }, { status: 403 });
    const tokenRef = db.collection("omnichannel_shopee_tokens").doc(getShopeeShopTokenDocumentId(user.companyId, shopId, environment));
    const tokenSnapshot = await tokenRef.get();
    if (!tokenSnapshot.exists) return Response.json({ error: "shop_not_connected" }, { status: 404 });
    let token = tokenSnapshot.data() as Token;
    if (token.companyId !== user.companyId || token.shopId !== shopId || (token.environment ?? "sandbox") !== environment || !token.accessToken || !token.refreshToken) return Response.json({ error: "shop_not_connected" }, { status: 404 });
    async function refresh() {
      const refreshPath = "/api/v2/auth/access_token/get";
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(refreshPath, apiConfig.apiHost);
      url.searchParams.set("partner_id", apiConfig.partnerId); url.searchParams.set("timestamp", String(timestamp)); url.searchParams.set("sign", sign(apiConfig.partnerId, refreshPath, timestamp, apiConfig.partnerKey));
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ partner_id: Number(apiConfig.partnerId), shop_id: shopId, refresh_token: token.refreshToken }), cache: "no-store", signal: AbortSignal.timeout(12000) });
      const result = await response.json().catch(() => null) as { access_token?: unknown; refresh_token?: unknown; expire_in?: unknown } | null;
      if (!response.ok || typeof result?.access_token !== "string" || typeof result.refresh_token !== "string") throw new Error("shopee_refresh_failed");
      token = { ...token, accessToken: result.access_token, refreshToken: result.refresh_token, accessTokenExpiresAt: Timestamp.fromMillis(Date.now() + (typeof result.expire_in === "number" ? result.expire_in : 14400) * 1000) };
      await tokenRef.set({ accessToken: token.accessToken, refreshToken: token.refreshToken, accessTokenExpiresAt: token.accessTokenExpiresAt, updatedAt: Timestamp.now() }, { merge: true });
    }
    async function callApi() {
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(path, apiConfig.apiHost);
      url.searchParams.set("partner_id", apiConfig.partnerId); url.searchParams.set("timestamp", String(timestamp)); url.searchParams.set("access_token", token.accessToken); url.searchParams.set("shop_id", String(shopId));
      url.searchParams.set("sign", sign(apiConfig.partnerId, path, timestamp, apiConfig.partnerKey, token.accessToken, String(shopId)));
      if (method === "GET") for (const [key, value] of Object.entries(payload)) url.searchParams.set(key, String(value));
      const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, ...(method === "POST" ? { body: JSON.stringify(payload) } : {}), cache: "no-store", signal: AbortSignal.timeout(15000) });
      const result = await response.json().catch(() => null) as { error?: string; message?: string; request_id?: string; response?: unknown } | null;
      if (!response.ok || !result || result.error) { const error = new Error("shopee_api_error") as ApiError; error.shopeeError = result?.error; error.shopeeMessage = result?.message?.slice(0, 240); error.requestId = result?.request_id; throw error; }
      return result;
    }
    if (token.accessTokenExpiresAt?.toMillis && token.accessTokenExpiresAt.toMillis() < Date.now() + 90000) await refresh();
    let result;
    try { result = await callApi(); } catch (error) {
      const code = error && typeof error === "object" && "shopeeError" in error ? String((error as ApiError).shopeeError ?? "").toLowerCase() : "";
      if (!["invalid_access_token", "invalid_acceess_token", "error_auth"].includes(code)) throw error;
      await refresh(); result = await callApi();
    }
    return Response.json({ action, result: result.response ?? {}, requestId: result.request_id ?? "" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const apiError = error as ApiError;
    const reason = error instanceof Error && ["shopee_api_error", "shopee_refresh_failed"].includes(error.message) ? error.message : "promotion_request_failed";
    return Response.json({ error: reason, ...(apiError.shopeeError ? { shopeeError: apiError.shopeeError } : {}), ...(apiError.shopeeMessage ? { shopeeMessage: apiError.shopeeMessage } : {}), ...(apiError.requestId ? { requestId: apiError.requestId } : {}) }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
