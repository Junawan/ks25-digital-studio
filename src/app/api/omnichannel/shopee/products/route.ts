import { createHmac } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getShopeeEnvironmentConfig, getShopeeShopTokenDocumentId, type ShopeeEnvironment } from "@/modules/omnichannel/shopee/config";

export const runtime = "nodejs";

const ITEM_LIST_PATH = "/api/v2/product/get_item_list";
const ITEM_INFO_PATH = "/api/v2/product/get_item_base_info";
const REFRESH_PATH = "/api/v2/auth/access_token/get";

type ShopeeEnvelope<T> = { error?: string; message?: string; request_id?: string; response?: T };
type ShopTokenDoc = {
  companyId: string;
  shopId: number;
  environment?: ShopeeEnvironment;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt?: Timestamp;
  refreshTokenExpiresAt?: Timestamp;
};

function signature(partnerId: string, path: string, timestamp: number, partnerKey: string, accessToken?: string, shopId?: string) {
  const base = `${partnerId}${path}${timestamp}${accessToken ?? ""}${shopId ?? ""}`;
  return createHmac("sha256", partnerKey).update(base).digest("hex");
}

async function signedGet<T>(path: string, config: { partnerId: string; partnerKey: string; apiHost: string }, token: ShopTokenDoc, params: Record<string, string | string[]>) {
  const timestamp = Math.floor(Date.now() / 1000);
  const url = new URL(path, config.apiHost);
  url.searchParams.set("partner_id", config.partnerId);
  url.searchParams.set("timestamp", String(timestamp));
  url.searchParams.set("access_token", token.accessToken);
  url.searchParams.set("shop_id", String(token.shopId));
  url.searchParams.set("sign", signature(config.partnerId, path, timestamp, config.partnerKey, token.accessToken, String(token.shopId)));
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) value.forEach((entry) => url.searchParams.append(key, entry));
    else url.searchParams.set(key, value);
  }
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
  const payload = await response.json().catch(() => null) as ShopeeEnvelope<T> | null;
  if (!response.ok || !payload || payload.error) {
    const error = new Error("shopee_api_error");
    Object.assign(error, { requestId: payload?.request_id, shopeeError: payload?.error, shopeeMessage: payload?.message });
    throw error;
  }
  return payload.response;
}

async function refreshToken(token: ShopTokenDoc, config: { partnerId: string; partnerKey: string; apiHost: string }) {
  const timestamp = Math.floor(Date.now() / 1000);
  const url = new URL(REFRESH_PATH, config.apiHost);
  url.searchParams.set("partner_id", config.partnerId);
  url.searchParams.set("timestamp", String(timestamp));
  url.searchParams.set("sign", signature(config.partnerId, REFRESH_PATH, timestamp, config.partnerKey));
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ partner_id: Number(config.partnerId), shop_id: token.shopId, refresh_token: token.refreshToken }),
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  const payload = await response.json().catch(() => null) as {
    access_token?: unknown; refresh_token?: unknown; expire_in?: unknown; refresh_token_expire_in?: unknown; error?: unknown; request_id?: unknown;
  } | null;
  if (!response.ok || !payload || typeof payload.access_token !== "string" || typeof payload.refresh_token !== "string") {
    const error = new Error("shopee_refresh_failed");
    (error as Error & { requestId?: string }).requestId = typeof payload?.request_id === "string" ? payload.request_id : undefined;
    throw error;
  }
  return {
    ...token,
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    accessTokenExpiresAt: Timestamp.fromMillis(Date.now() + (typeof payload.expire_in === "number" ? payload.expire_in : 14_400) * 1000),
    ...(typeof payload.refresh_token_expire_in === "number"
      ? { refreshTokenExpiresAt: Timestamp.fromMillis(Date.now() + payload.refresh_token_expire_in * 1000) }
      : {}),
  };
}

function safeNumber(value: unknown, fallback = 0) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function isInvalidAccessToken(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const code = "shopeeError" in error ? String(error.shopeeError ?? "").toLowerCase() : "";
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return ["invalid_access_token", "invalid_acceess_token", "error_auth"].includes(code)
    || message.includes("invalid access_token");
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { shopId?: unknown; offset?: unknown; status?: unknown; itemId?: unknown; includeModels?: unknown; environment?: unknown } | null;
  const environment: ShopeeEnvironment = body?.environment === "live" ? "live" : "sandbox";
  const config = getShopeeEnvironmentConfig(environment);
  if (!config) return Response.json({ error: "shopee_setup_incomplete" }, { status: 503 });
  const apiConfig = { partnerId: config.partnerId, partnerKey: config.partnerKey, apiHost: config.apiHost };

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

    const shopId = typeof body?.shopId === "string" && /^\d+$/.test(body.shopId) ? Number(body.shopId) : NaN;
    if (!Number.isSafeInteger(shopId)) return Response.json({ error: "invalid_shop" }, { status: 400 });

    const tokenRef = db.collection("omnichannel_shopee_tokens").doc(getShopeeShopTokenDocumentId(user.companyId, shopId, environment));
    const tokenSnapshot = await tokenRef.get();
    if (!tokenSnapshot.exists) return Response.json({ error: "shop_not_connected" }, { status: 404 });
    let token = tokenSnapshot.data() as ShopTokenDoc;
    if (token.companyId !== user.companyId || token.shopId !== shopId
      || (token.environment ?? "sandbox") !== environment || !token.accessToken || !token.refreshToken) {
      return Response.json({ error: "shop_not_connected" }, { status: 404 });
    }

    if (token.accessTokenExpiresAt?.toMillis && token.accessTokenExpiresAt.toMillis() < Date.now() + 90_000) {
      token = await refreshToken(token, config);
      await tokenRef.set({
        accessToken: token.accessToken,
        refreshToken: token.refreshToken,
        accessTokenExpiresAt: token.accessTokenExpiresAt,
        ...(token.refreshTokenExpiresAt ? { refreshTokenExpiresAt: token.refreshTokenExpiresAt } : {}),
        updatedAt: Timestamp.now(),
      }, { merge: true });
    }

    async function getWithTokenRecovery<T>(path: string, params: Record<string, string | string[]>) {
      try {
        return await signedGet<T>(path, apiConfig, token, params);
      } catch (error) {
        if (!isInvalidAccessToken(error)) throw error;
        token = await refreshToken(token, apiConfig);
        await tokenRef.set({
          accessToken: token.accessToken,
          refreshToken: token.refreshToken,
          accessTokenExpiresAt: token.accessTokenExpiresAt,
          ...(token.refreshTokenExpiresAt ? { refreshTokenExpiresAt: token.refreshTokenExpiresAt } : {}),
          updatedAt: Timestamp.now(),
        }, { merge: true });
        return signedGet<T>(path, apiConfig, token, params);
      }
    }

    const offset = body && typeof body.offset === "number" && Number.isSafeInteger(body.offset) && body.offset >= 0 ? body.offset : 0;
    const requestedItemId = typeof body?.itemId === "string" ? body.itemId.trim() : "";
    if (requestedItemId && !/^\d+$/.test(requestedItemId)) return Response.json({ error: "invalid_item_id" }, { status: 400 });
    const requestedStatus = body?.status;
    const status: "NORMAL" | "UNLIST" | "ALL" = requestedStatus === "NORMAL" || requestedStatus === "UNLIST" ? requestedStatus : "ALL";
    const pageSize = 50;
    type ProductList = {
      item?: Array<{ item_id: number | string; item_status?: string; update_time?: number }>;
      item_list?: Array<{ item_id: number | string; item_status?: string; update_time?: number }>;
      has_next_page?: boolean;
      total_count?: number;
      next_offset?: number;
    };
    let list: ProductList = {};
    if (!requestedItemId) {
      list = await getWithTokenRecovery<ProductList>(ITEM_LIST_PATH, {
        offset: String(offset),
        page_size: String(pageSize),
        item_status: status === "ALL"
          ? ["NORMAL", "BANNED", "UNLIST", "REVIEWING", "SELLER_DELETE", "SHOPEE_DELETE"]
          : [status],
      }) ?? {};
    }
    const itemEntries = list.item ?? list.item_list ?? [];
    const itemIds = requestedItemId ? [requestedItemId] : itemEntries.map((item) => String(item.item_id)).filter((id) => /^\d+$/.test(id));

    type ProductInfo = {
      item_id?: number | string;
      item_name?: string;
      item_sku?: string;
      description?: string;
      category_id?: number;
      item_status?: string;
      update_time?: number;
      images?: { image_id_list?: string[]; image_url_list?: string[] };
      image?: { image_id_list?: string[]; image_url_list?: string[] };
      price_info?: { current_price?: number; original_price?: number }[] | { current_price?: number; original_price?: number };
      normal_stock?: number;
      weight?: number | string;
      dimension?: { package_height?: number; package_length?: number; package_width?: number };
      stock_info_v2?: { summary_info?: { total_available_stock?: number }; seller_stock?: Array<{ location_id?: string; stock?: number }> };
    };
    let details: ProductInfo[] = [];
    if (itemIds.length) {
      const info = await getWithTokenRecovery<{ item_list?: ProductInfo[] }>(ITEM_INFO_PATH, { item_id_list: itemIds.join(",") });
      details = info?.item_list ?? [];
    }

    const detailsById = new Map(details.map((item) => [String(item.item_id ?? ""), item]));

    const products = itemIds.flatMap((itemId) => {
      const item = detailsById.get(itemId);
      if (!item) return [];
      const priceInfo = Array.isArray(item.price_info) ? item.price_info[0] : item.price_info;
      const sellerStockEntries = item.stock_info_v2?.seller_stock;
      const sellerStock = sellerStockEntries?.reduce((sum, entry) => sum + safeNumber(entry.stock), 0);
      const stockValue = item.stock_info_v2?.summary_info?.total_available_stock ?? sellerStock ?? item.normal_stock;
      return {
        itemId: String(item.item_id ?? ""),
        name: String(item.item_name ?? "Produk tanpa nama"),
        sku: String(item.item_sku ?? ""),
        status: String(item.item_status ?? status),
        price: priceInfo ? safeNumber(priceInfo.current_price ?? priceInfo.original_price) : null,
        stock: stockValue === undefined ? null : safeNumber(stockValue),
        imageUrl: item.images?.image_url_list?.[0] ?? item.image?.image_url_list?.[0] ?? "",
        updatedAt: typeof item.update_time === "number" ? new Date(item.update_time * 1000).toISOString() : null,
        ...(requestedItemId ? {
          description: String(item.description ?? ""),
          categoryId: typeof item.category_id === "number" ? item.category_id : null,
          imageIds: item.images?.image_id_list ?? item.image?.image_id_list ?? [],
          imageUrls: item.images?.image_url_list ?? item.image?.image_url_list ?? [],
          sellerStock: sellerStockEntries?.map((entry) => ({ locationId: String(entry.location_id ?? ""), stock: safeNumber(entry.stock) })) ?? [],
          itemWeight: item.weight == null ? null : safeNumber(item.weight),
          itemDimension: item.dimension ? { height: safeNumber(item.dimension.package_height), length: safeNumber(item.dimension.package_length), width: safeNumber(item.dimension.package_width) } : null,
        } : {}),
      };
    });

    let models: Array<{ modelId: string; name: string; tierIndex: number[]; sku: string; price: number | null; stock: number | null; weight: number | null; dimension: { height: number; length: number; width: number } | null; locations: Array<{ locationId: string; stock: number }> }> = [];
    let tiers: Array<{ name: string; options: string[] }> = [];
    if (requestedItemId && body?.includeModels === true) {
      type ModelListResponse = { model?: Array<{ model_id?: number | string; model_sku?: string; model_status?: string; weight?: number | string; dimension?: { package_height?: number; package_length?: number; package_width?: number }; price_info?: Array<{ original_price?: number; current_price?: number }>;
        stock_info_v2?: { summary_info?: { total_available_stock?: number }; seller_stock?: Array<{ location_id?: string; stock?: number }> }; tier_index?: number[] }>;
        tier_variation?: Array<{ name?: string; option_list?: Array<{ option?: string }> }> };
      const response = await getWithTokenRecovery<ModelListResponse>("/api/v2/product/get_model_list", { item_id: requestedItemId });
      tiers = (response?.tier_variation ?? []).map((tier) => ({ name: String(tier.name ?? ""), options: (tier.option_list ?? []).map((option) => String(option.option ?? "")) }));
      models = (response?.model ?? []).map((model) => {
        const priceInfo = model.price_info?.[0];
        const locationStock = model.stock_info_v2?.seller_stock ?? [];
        const tierName = (model.tier_index ?? []).map((index, tierIndex) => tiers[tierIndex]?.options?.[index] ?? "")
          .filter(Boolean).join(" / ");
        return {
          modelId: String(model.model_id ?? "0"),
          name: tierName || "Produk utama",
          tierIndex: model.tier_index ?? [],
          sku: String(model.model_sku ?? ""),
          weight: model.weight == null ? null : safeNumber(model.weight),
          dimension: model.dimension ? { height: safeNumber(model.dimension.package_height), length: safeNumber(model.dimension.package_length), width: safeNumber(model.dimension.package_width) } : null,
          price: priceInfo ? safeNumber(priceInfo.original_price ?? priceInfo.current_price) : null,
          stock: locationStock.reduce((sum, entry) => sum + safeNumber(entry.stock), 0),
          locations: locationStock.map((entry) => ({ locationId: String(entry.location_id ?? ""), stock: safeNumber(entry.stock) })),
        };
      });
      if (!models.length && products.length) {
        const product = products[0];
        models = [{ modelId: "0", name: "Produk utama", tierIndex: [], weight: product.itemWeight ?? null, dimension: product.itemDimension ?? null, sku: product.sku, price: product.price, stock: product.stock,
          locations: (product.sellerStock ?? []).map((entry) => ({ locationId: entry.locationId, stock: entry.stock })) }];
      }
    }

    return Response.json({
      products,
      ...(requestedItemId && body?.includeModels === true ? { models, tiers } : {}),
      totalCount: requestedItemId ? products.length : typeof list.total_count === "number" ? list.total_count : products.length,
      listedCount: itemIds.length,
      detailCount: details.length,
      status,
      diagnostics: {
        itemArrayKey: requestedItemId ? "manual_item_id" : Array.isArray(list.item) ? "item" : Array.isArray(list.item_list) ? "item_list" : "none",
        responseTotalCount: requestedItemId ? products.length : typeof list.total_count === "number" ? list.total_count : null,
      },
      hasNextPage: requestedItemId ? false : list.has_next_page === true,
      nextOffset: requestedItemId ? offset : typeof list.next_offset === "number" ? list.next_offset : offset + itemIds.length,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const shopeeError = error && typeof error === "object" && "shopeeError" in error ? String(error.shopeeError ?? "") : "";
    const shopeeMessage = error && typeof error === "object" && "shopeeMessage" in error ? String(error.shopeeMessage ?? "").slice(0, 240) : "";
    const requestId = error && typeof error === "object" && "requestId" in error ? String(error.requestId ?? "") : "";
    const reason = error instanceof Error && error.message === "shopee_refresh_failed" ? "shopee_refresh_failed"
      : error instanceof Error && error.message === "shopee_api_error" ? "shopee_api_error"
        : "catalog_load_failed";
    return Response.json({ error: reason, ...(shopeeError ? { shopeeError } : {}), ...(shopeeMessage ? { shopeeMessage } : {}), ...(requestId ? { requestId } : {}) }, { status: 502 });
  }
}
