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
    modelUpdateList?: unknown;
    tierVariations?: unknown; modelList?: unknown;
    tierName?: unknown; option?: unknown; options?: unknown; existingModels?: unknown; tierIndex?: unknown; price?: unknown; stock?: unknown; modelSku?: unknown; weight?: unknown; dimension?: unknown; baseOption?: unknown; baseModel?: unknown;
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
    if (body.weight !== undefined) {
      const weight = Number(body.weight);
      if (!Number.isFinite(weight) || weight <= 0) return Response.json({ error: "invalid_item_weight" }, { status: 400 });
      payload.weight = weight;
    }
    if (body.dimension !== undefined) {
      const dimension = body.dimension && typeof body.dimension === "object" ? body.dimension as Record<string, unknown> : null;
      const height = Number(dimension?.height); const length = Number(dimension?.length); const width = Number(dimension?.width);
      if (![height, length, width].every((value) => Number.isSafeInteger(value) && value > 0)) return Response.json({ error: "invalid_item_dimension" }, { status: 400 });
      payload.dimension = { package_height: height, package_length: length, package_width: width };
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
  } else if (action === "update_model") {
    const modelUpdateList = Array.isArray(body.modelUpdateList) ? body.modelUpdateList : [];
    if (!modelUpdateList.length || modelUpdateList.length > 50 || modelUpdateList.some((entry) => !entry || typeof entry !== "object"
      || !/^\d+$/.test(String((entry as { modelId?: unknown }).modelId))
      || ((entry as { weight?: unknown }).weight !== undefined && (!Number.isFinite(Number((entry as { weight?: unknown }).weight)) || Number((entry as { weight?: unknown }).weight) <= 0))
      || ((entry as { dimension?: unknown }).dimension !== undefined && (() => {
        const dimension = (entry as { dimension?: unknown }).dimension;
        if (!dimension || typeof dimension !== "object") return true;
        const values = dimension as { height?: unknown; length?: unknown; width?: unknown };
        return ![values.height, values.length, values.width].every((value) => Number.isSafeInteger(Number(value)) && Number(value) > 0);
      })()))) {
      return Response.json({ error: "invalid_model_updates" }, { status: 400 });
    }
    payload = { item_id: itemId, model: modelUpdateList.map((entry) => {
      const row = entry as { modelId: string | number; weight?: string | number; dimension?: { height: string | number; length: string | number; width: string | number } };
      return { model_id: Number(row.modelId), ...(row.weight !== undefined ? { weight: Number(row.weight) } : {}),
        ...(row.dimension ? { dimension: { package_height: Number(row.dimension.height), package_length: Number(row.dimension.length), package_width: Number(row.dimension.width) } } : {}) };
    }) };
    path = "/api/v2/product/update_model";
  } else if (action === "update_variation_names") {
    const tierVariations = Array.isArray(body.tierVariations) ? body.tierVariations : [];
    const modelList = Array.isArray(body.modelList) ? body.modelList : [];
    if (tierVariations.length < 1 || tierVariations.length > 2 || tierVariations.some((entry) => !entry || typeof entry !== "object"
      || typeof (entry as { name?: unknown }).name !== "string" || !(entry as { name: string }).name.trim() || (entry as { name: string }).name.trim().length > 20
      || !Array.isArray((entry as { options?: unknown }).options) || !(entry as { options: unknown[] }).options.length || (entry as { options: unknown[] }).options.length > 20
      || (entry as { options: unknown[] }).options.some((option) => typeof option !== "string" || !option.trim() || option.trim().length > 20)
      || new Set((entry as { options: string[] }).options.map((option) => option.trim().toLowerCase())).size !== (entry as { options: string[] }).options.length)
      || modelList.length < 1 || modelList.length > 50 || modelList.some((entry) => !entry || typeof entry !== "object"
        || !/^\d+$/.test(String((entry as { modelId?: unknown }).modelId)) || !Array.isArray((entry as { tierIndex?: unknown }).tierIndex)
        || (entry as { tierIndex: unknown[] }).tierIndex.length !== tierVariations.length
        || (entry as { tierIndex: unknown[] }).tierIndex.some((index, tier) => !Number.isSafeInteger(Number(index)) || Number(index) < 0 || Number(index) >= (tierVariations[tier] as { options: unknown[] }).options.length))) {
      return Response.json({ error: "invalid_variation_names" }, { status: 400 });
    }
    payload = { item_id: itemId,
      tier_variation: tierVariations.map((entry) => ({ name: (entry as { name: string }).name.trim(), option_list: (entry as { options: string[] }).options.map((option) => ({ option: option.trim() })) })),
      model_list: modelList.map((entry) => ({ model_id: Number((entry as { modelId: string | number }).modelId), tier_index: (entry as { tierIndex: number[] }).tierIndex.map(Number) })),
    };
    path = "/api/v2/product/update_tier_variation";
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
  } else if (action === "init_variant") {
    const tierName = typeof body.tierName === "string" ? body.tierName.trim() : "";
    const baseOption = typeof body.baseOption === "string" ? body.baseOption.trim() : "";
    const option = typeof body.option === "string" ? body.option.trim() : "";
    const baseModel = body.baseModel && typeof body.baseModel === "object" ? body.baseModel as Record<string, unknown> : null;
    const basePrice = Number(baseModel?.price);
    const baseWeight = Number(baseModel?.weight);
    const baseStock = Array.isArray(baseModel?.sellerStock) ? baseModel.sellerStock : [];
    const baseDimension = baseModel?.dimension && typeof baseModel.dimension === "object" ? baseModel.dimension as Record<string, unknown> : null;
    const dimension = body.dimension && typeof body.dimension === "object" ? body.dimension as Record<string, unknown> : null;
    const height = Number(dimension?.height); const length = Number(dimension?.length); const width = Number(dimension?.width);
    if (!tierName || tierName.length > 20 || !baseOption || baseOption.length > 20 || !option || option.length > 20
      || baseOption.toLowerCase() === option.toLowerCase() || !Number.isFinite(basePrice) || basePrice <= 0
      || !Number.isFinite(baseWeight) || baseWeight <= 0 || !Array.isArray(baseStock) || !baseStock.length
      || baseStock.some((entry) => !entry || typeof entry !== "object" || !Number.isSafeInteger(Number((entry as { stock?: unknown }).stock)) || Number((entry as { stock?: unknown }).stock) < 0)
      || (baseDimension && ![baseDimension.height, baseDimension.length, baseDimension.width].every((value) => Number.isSafeInteger(Number(value)) && Number(value) > 0))
      || !Number.isFinite(Number(body.price)) || Number(body.price) <= 0 || !Number.isSafeInteger(Number(body.stock)) || Number(body.stock) < 0
      || !Number.isFinite(Number(body.weight)) || Number(body.weight) <= 0 || ![height, length, width].every((value) => Number.isSafeInteger(value) && value > 0)) {
      return Response.json({ error: "invalid_initial_variant_request" }, { status: 400 });
    }
    const baseSku = typeof baseModel?.sku === "string" ? baseModel.sku.trim() : "";
    const newSku = typeof body.modelSku === "string" ? body.modelSku.trim() : "";
    payload = { item_id: itemId, tier_variation: [{ name: tierName, option_list: [{ option: baseOption }, { option }] }], model: [
      { tier_index: [0], original_price: basePrice, model_sku: baseSku, seller_stock: baseStock.map((entry) => {
        const row = entry as { stock: number; locationId?: string };
        return { stock: Number(row.stock), ...(row.locationId ? { location_id: row.locationId } : {}) };
      }), weight: baseWeight, ...(baseDimension ? { dimension: { package_height: Number(baseDimension.height), package_length: Number(baseDimension.length), package_width: Number(baseDimension.width) } } : {}) },
      { tier_index: [1], original_price: Number(body.price), model_sku: newSku, seller_stock: [{ stock: Number(body.stock) }], weight: Number(body.weight),
        dimension: { package_height: height, package_length: length, package_width: width } },
    ] };
    path = "/api/v2/product/init_tier_variation";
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
