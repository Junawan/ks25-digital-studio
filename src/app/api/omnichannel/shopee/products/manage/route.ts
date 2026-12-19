import { createHmac } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getShopeeEnvironmentConfig, getShopeeShopTokenDocumentId, type ShopeeEnvironment } from "@/modules/omnichannel/shopee/config";

export const runtime = "nodejs";

type ShopToken = {
  companyId: string;
  shopId: number;
  environment?: ShopeeEnvironment;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt?: Timestamp;
  refreshTokenExpiresAt?: Timestamp;
};
type ApiError = Error & { requestId?: string; shopeeError?: string; shopeeMessage?: string };

function sign(partnerId: string, path: string, timestamp: number, partnerKey: string, accessToken?: string, shopId?: string) {
  return createHmac("sha256", partnerKey).update(`${partnerId}${path}${timestamp}${accessToken ?? ""}${shopId ?? ""}`).digest("hex");
}

function isInvalidToken(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const code = "shopeeError" in error ? String(error.shopeeError ?? "").toLowerCase() : "";
  return ["invalid_access_token", "invalid_acceess_token", "error_auth"].includes(code);
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as (Record<string, unknown> & {
    shopId?: unknown; environment?: unknown; itemId?: unknown; action?: unknown;
    itemName?: unknown; description?: unknown; itemStatus?: unknown; imageIds?: unknown; priceList?: unknown; stockList?: unknown;
    tierName?: unknown; option?: unknown; options?: unknown; existingModels?: unknown; tierIndex?: unknown; price?: unknown; stock?: unknown; modelSku?: unknown; weight?: unknown; dimension?: unknown;
  }) | null;
  if (!body) return Response.json({ error: "invalid_request_body" }, { status: 400 });
  const environment: ShopeeEnvironment = body?.environment === "live" ? "live" : "sandbox";
  const config = getShopeeEnvironmentConfig(environment);
  if (!config) return Response.json({ error: "shopee_setup_incomplete" }, { status: 503 });
  const apiConfig = config;

  const authorization = request.headers.get("authorization") ?? "";
  const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!idToken) return Response.json({ error: "unauthorized" }, { status: 401 });

  const itemId = typeof body?.itemId === "string" && /^\d+$/.test(body.itemId) ? Number(body.itemId) : NaN;
  const shopId = typeof body?.shopId === "string" && /^\d+$/.test(body.shopId) ? Number(body.shopId) : NaN;
  if (!Number.isSafeInteger(itemId) || !Number.isSafeInteger(shopId)) return Response.json({ error: "invalid_product_or_shop" }, { status: 400 });

  const action = body?.action;
  let path: string;
  let payload: Record<string, unknown>;
  if (action === "update_basic") {
    payload = { item_id: itemId };
    if (typeof body.itemName === "string") {
      const itemName = body.itemName.trim();
      if (!itemName || itemName.length > 120) return Response.json({ error: "invalid_item_name" }, { status: 400 });
      payload.item_name = itemName;
    }
    if (typeof body.description === "string") {
      const description = body.description.trim();
      if (description.length > 5000) return Response.json({ error: "description_too_long" }, { status: 400 });
      payload.description = description;
    }
    if (body.itemStatus === "NORMAL" || body.itemStatus === "UNLIST") payload.item_status = body.itemStatus;
    if (Array.isArray(body.imageIds)) {
      if (!body.imageIds.length || body.imageIds.length > 9 || body.imageIds.some((imageId) => typeof imageId !== "string" || !imageId.trim())) {
        return Response.json({ error: "invalid_image_ids" }, { status: 400 });
      }
      payload.image = { image_id_list: body.imageIds };
    }
    if (!Object.keys(payload).some((key) => key !== "item_id")) return Response.json({ error: "no_product_changes" }, { status: 400 });
    path = "/api/v2/product/update_item";
  } else if (action === "update_price") {
    const priceList = Array.isArray(body.priceList) ? body.priceList : [];
    if (!priceList.length || priceList.length > 50 || priceList.some((entry) => !entry || typeof entry !== "object"
      || !("modelId" in entry) || !/^\d+$/.test(String(entry.modelId)) || !Number.isFinite(Number(entry.price)) || Number(entry.price) <= 0)) {
      return Response.json({ error: "invalid_price_list" }, { status: 400 });
    }
    payload = { item_id: itemId, price_list: priceList.map((entry) => ({
      model_id: Number((entry as { modelId: string | number }).modelId),
      original_price: Number((entry as { price: string | number }).price),
    })) };
    path = "/api/v2/product/update_price";
  } else if (action === "update_stock") {
    const stockList = Array.isArray(body.stockList) ? body.stockList : [];
    if (!stockList.length || stockList.length > 50 || stockList.some((entry) => !entry || typeof entry !== "object"
      || !("modelId" in entry) || !/^\d+$/.test(String(entry.modelId)) || !Array.isArray((entry as { sellerStock?: unknown }).sellerStock)
      || !(entry as { sellerStock: unknown[] }).sellerStock.length || (entry as { sellerStock: unknown[] }).sellerStock.some((location) => !location || typeof location !== "object"
        || !Number.isSafeInteger(Number((location as { stock?: unknown }).stock)) || Number((location as { stock?: unknown }).stock) < 0
        || ("locationId" in location && typeof (location as { locationId?: unknown }).locationId !== "string")))) {
      return Response.json({ error: "invalid_stock_list" }, { status: 400 });
    }
    payload = { item_id: itemId, stock_list: stockList.map((entry) => {
      const row = entry as { modelId: string | number; sellerStock: Array<{ stock: string | number; locationId?: string }> };
      const sellerStock = row.sellerStock.map((location) => ({ stock: Number(location.stock),
        ...(typeof location.locationId === "string" && location.locationId ? { location_id: location.locationId } : {}) }));
      return { model_id: Number(row.modelId), seller_stock: sellerStock };
    }) };
    path = "/api/v2/product/update_stock";
  } else if (action === "add_variant") {
    const tierName = typeof body.tierName === "string" ? body.tierName.trim() : "";
    const option = typeof body.option === "string" ? body.option.trim() : "";
    const options = Array.isArray(body.options) ? body.options.filter((value): value is string => typeof value === "string").map((value) => value.trim()) : [];
    const models = Array.isArray(body.existingModels) ? body.existingModels : [];
    const tierIndex = Array.isArray(body.tierIndex) ? body.tierIndex.map(Number) : [];
    const price = Number(body.price);
    const stock = Number(body.stock);
    const sku = typeof body.modelSku === "string" ? body.modelSku.trim() : "";
    const weight = Number(body.weight);
    const dimension = body.dimension && typeof body.dimension === "object" ? body.dimension as Record<string, unknown> : null;
    const packageHeight = Number(dimension?.height);
    const packageLength = Number(dimension?.length);
    const packageWidth = Number(dimension?.width);
    if (!tierName || tierName.length > 20 || !option || option.length > 20 || options.length < 1 || options.length >= 20
      || options.some((value) => !value || value.length > 20) || options.some((value) => value.toLowerCase() === option.toLowerCase())
      || models.length < 1 || models.length > 50 || models.some((model) => !model || typeof model !== "object"
        || !/^\d+$/.test(String((model as { modelId?: unknown }).modelId))
        || !Array.isArray((model as { tierIndex?: unknown }).tierIndex)
        || (model as { tierIndex: unknown[] }).tierIndex.some((index) => !Number.isSafeInteger(Number(index)) || Number(index) < 0))
      || tierIndex.length !== 1 || !Number.isSafeInteger(tierIndex[0]) || tierIndex[0] !== options.length
      || !Number.isFinite(price) || price <= 0 || !Number.isSafeInteger(stock) || stock < 0 || sku.length > 100
      || !Number.isFinite(weight) || weight <= 0 || !Number.isSafeInteger(packageHeight) || packageHeight <= 0
      || !Number.isSafeInteger(packageLength) || packageLength <= 0 || !Number.isSafeInteger(packageWidth) || packageWidth <= 0) {
      return Response.json({ error: "invalid_variant_request" }, { status: 400 });
    }
    payload = {
      item_id: itemId,
      tier_variation: [{ name: tierName, option_list: [...options, option].map((value) => ({ option: value })) }],
      model_list: models.map((model) => ({ tier_index: (model as { tierIndex: number[] }).tierIndex, model_id: Number((model as { modelId: string }).modelId) })),
    };
    path = "/api/v2/product/update_tier_variation";
  } else {
    return Response.json({ error: "unsupported_product_action" }, { status: 400 });
  }

  let variantStructureUpdated = false;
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
    let token = tokenSnapshot.data() as ShopToken;
    if (token.companyId !== user.companyId || token.shopId !== shopId || (token.environment ?? "sandbox") !== environment
      || !token.accessToken || !token.refreshToken) return Response.json({ error: "shop_not_connected" }, { status: 404 });

    const apiHost = config.apiHost;
    async function refreshToken() {
      const refreshPath = "/api/v2/auth/access_token/get";
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(refreshPath, apiHost);
      url.searchParams.set("partner_id", apiConfig.partnerId);
      url.searchParams.set("timestamp", String(timestamp));
      url.searchParams.set("sign", sign(apiConfig.partnerId, refreshPath, timestamp, apiConfig.partnerKey));
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ partner_id: Number(apiConfig.partnerId), shop_id: shopId, refresh_token: token.refreshToken }),
        cache: "no-store", signal: AbortSignal.timeout(12_000) });
      const data = await response.json().catch(() => null) as { access_token?: unknown; refresh_token?: unknown; expire_in?: unknown; refresh_token_expire_in?: unknown } | null;
      if (!response.ok || typeof data?.access_token !== "string" || typeof data.refresh_token !== "string") throw new Error("shopee_refresh_failed");
      token = { ...token, accessToken: data.access_token, refreshToken: data.refresh_token,
        accessTokenExpiresAt: Timestamp.fromMillis(Date.now() + (typeof data.expire_in === "number" ? data.expire_in : 14_400) * 1000),
        ...(typeof data.refresh_token_expire_in === "number" ? { refreshTokenExpiresAt: Timestamp.fromMillis(Date.now() + data.refresh_token_expire_in * 1000) } : {}) };
      await tokenRef.set({ accessToken: token.accessToken, refreshToken: token.refreshToken,
        accessTokenExpiresAt: token.accessTokenExpiresAt, ...(token.refreshTokenExpiresAt ? { refreshTokenExpiresAt: token.refreshTokenExpiresAt } : {}), updatedAt: Timestamp.now() }, { merge: true });
    }
    async function callApi(apiPath = path, apiPayload = payload) {
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(apiPath, apiHost);
      url.searchParams.set("partner_id", apiConfig.partnerId);
      url.searchParams.set("timestamp", String(timestamp));
      url.searchParams.set("access_token", token.accessToken);
      url.searchParams.set("shop_id", String(shopId));
      url.searchParams.set("sign", sign(apiConfig.partnerId, apiPath, timestamp, apiConfig.partnerKey, token.accessToken, String(shopId)));
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(apiPayload),
        cache: "no-store", signal: AbortSignal.timeout(15_000) });
      const data = await response.json().catch(() => null) as { error?: string; message?: string; request_id?: string; response?: unknown } | null;
      if (!response.ok || !data || data.error) {
        const error = new Error("shopee_api_error") as ApiError;
        error.shopeeError = data?.error;
        error.shopeeMessage = data?.message?.slice(0, 240);
        error.requestId = data?.request_id;
        throw error;
      }
      return data;
    }

    if (token.accessTokenExpiresAt?.toMillis && token.accessTokenExpiresAt.toMillis() < Date.now() + 90_000) await refreshToken();
    let result;
    try { result = await callApi(); }
    catch (error) { if (!isInvalidToken(error)) throw error; await refreshToken(); result = await callApi(); }
    if (action === "add_variant") {
      variantStructureUpdated = true;
      const newModelPayload = { item_id: itemId, model_list: [{
        tier_index: (body?.tierIndex as number[]), original_price: Number(body?.price), model_sku: String(body?.modelSku ?? ""),
        seller_stock: [{ stock: Number(body?.stock) }], weight: Number(body?.weight),
        dimension: { package_height: Number((body?.dimension as Record<string, unknown>).height), package_length: Number((body?.dimension as Record<string, unknown>).length), package_width: Number((body?.dimension as Record<string, unknown>).width) },
      }] };
      const addPath = "/api/v2/product/add_model";
      try { result = await callApi(addPath, newModelPayload); }
      catch (error) {
        if (!isInvalidToken(error)) throw error;
        await refreshToken();
        result = await callApi(addPath, newModelPayload);
      }
    }
    return Response.json({ action, result: result.response ?? {}, requestId: result.request_id ?? "", warning: result.message ?? "" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const apiError = error as ApiError;
    const reason = error instanceof Error && error.message === "shopee_refresh_failed" ? "shopee_refresh_failed"
      : error instanceof Error && error.message === "shopee_api_error" ? "shopee_api_error" : "product_update_failed";
    return Response.json({ error: reason, ...(action === "add_variant" && variantStructureUpdated ? { partial: true } : {}), ...(apiError.shopeeError ? { shopeeError: apiError.shopeeError } : {}),
      ...(apiError.shopeeMessage ? { shopeeMessage: apiError.shopeeMessage } : {}), ...(apiError.requestId ? { requestId: apiError.requestId } : {}) },
    { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
