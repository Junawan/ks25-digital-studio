import { createHmac } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getShopeeEnvironmentConfig, getShopeeShopTokenDocumentId, type ShopeeEnvironment } from "@/modules/omnichannel/shopee/config";

export const runtime = "nodejs";

const ORDER_LIST_PATH = "/api/v2/order/get_order_list";
const ORDER_DETAIL_PATH = "/api/v2/order/get_order_detail";
const REFRESH_PATH = "/api/v2/auth/access_token/get";
const MAX_RANGE_SECONDS = 15 * 24 * 60 * 60;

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
type OrderStatus = "UNPAID" | "READY_TO_SHIP" | "PROCESSED" | "SHIPPED" | "TO_CONFIRM_RECEIVE" | "COMPLETED" | "IN_CANCEL" | "CANCELLED" | "TO_RETURN" | "INVOICE_PENDING";
type OrderItem = {
  item_name?: string;
  model_name?: string;
  model_quantity_purchased?: number;
  model_discounted_price?: number;
  item_sku?: string;
  model_sku?: string;
};
type OrderDetail = {
  order_sn?: string;
  order_status?: string;
  create_time?: number;
  total_amount?: number;
  currency?: string;
  item_list?: OrderItem[];
  shipping_carrier?: string;
  tracking_number?: string;
  package_list?: Array<{ shipping_carrier?: string; package_number?: string; tracking_number?: string; logistics_channel_id?: number }>;
};

function signature(partnerId: string, path: string, timestamp: number, partnerKey: string, accessToken?: string, shopId?: string) {
  return createHmac("sha256", partnerKey)
    .update(`${partnerId}${path}${timestamp}${accessToken ?? ""}${shopId ?? ""}`)
    .digest("hex");
}

function isInvalidAccessToken(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const code = "shopeeError" in error ? String(error.shopeeError ?? "").toLowerCase() : "";
  return ["invalid_access_token", "invalid_acceess_token", "error_auth"].includes(code);
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as {
    shopId?: unknown;
    environment?: unknown;
    status?: unknown;
    cursor?: unknown;
    timeFrom?: unknown;
    timeTo?: unknown;
  } | null;
  const environment: ShopeeEnvironment = body?.environment === "live" ? "live" : "sandbox";
  const config = getShopeeEnvironmentConfig(environment);
  if (!config) return Response.json({ error: "shopee_setup_incomplete" }, { status: 503 });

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
    const now = Math.floor(Date.now() / 1000);
    const requestedTimeTo = typeof body?.timeTo === "number" && Number.isSafeInteger(body.timeTo) ? body.timeTo : now;
    // Date inputs represent whole calendar days and their end timestamp is 23:59:59.
    // For today's date that timestamp is still in the future, so cap it at now.
    const timeTo = Math.min(requestedTimeTo, now);
    const timeFrom = typeof body?.timeFrom === "number" && Number.isSafeInteger(body.timeFrom) ? body.timeFrom : timeTo - 7 * 24 * 60 * 60;
    if (timeFrom < 0 || timeFrom > now || timeTo <= timeFrom || timeTo - timeFrom > MAX_RANGE_SECONDS) {
      return Response.json({ error: "invalid_time_range" }, { status: 400 });
    }
    const status = typeof body?.status === "string" && body.status !== "ALL" ? body.status as OrderStatus : null;
    const allowedStatuses: OrderStatus[] = ["UNPAID", "READY_TO_SHIP", "PROCESSED", "SHIPPED", "TO_CONFIRM_RECEIVE", "COMPLETED", "IN_CANCEL", "CANCELLED", "TO_RETURN", "INVOICE_PENDING"];
    if (status && !allowedStatuses.includes(status)) return Response.json({ error: "invalid_order_status" }, { status: 400 });
    const cursor = typeof body?.cursor === "string" ? body.cursor.slice(0, 1024) : "";

    const tokenRef = db.collection("omnichannel_shopee_tokens")
      .doc(getShopeeShopTokenDocumentId(user.companyId, shopId, environment));
    const tokenSnapshot = await tokenRef.get();
    if (!tokenSnapshot.exists) return Response.json({ error: "shop_not_connected" }, { status: 404 });
    let token = tokenSnapshot.data() as ShopTokenDoc;
    if (token.companyId !== user.companyId || token.shopId !== shopId
      || (token.environment ?? "sandbox") !== environment || !token.accessToken || !token.refreshToken) {
      return Response.json({ error: "shop_not_connected" }, { status: 404 });
    }

    const apiConfig = { partnerId: config.partnerId, partnerKey: config.partnerKey, apiHost: config.apiHost };
    async function refreshToken() {
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(REFRESH_PATH, apiConfig.apiHost);
      url.searchParams.set("partner_id", apiConfig.partnerId);
      url.searchParams.set("timestamp", String(timestamp));
      url.searchParams.set("sign", signature(apiConfig.partnerId, REFRESH_PATH, timestamp, apiConfig.partnerKey));
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ partner_id: Number(apiConfig.partnerId), shop_id: shopId, refresh_token: token.refreshToken }),
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
      const payload = await response.json().catch(() => null) as {
        access_token?: unknown; refresh_token?: unknown; expire_in?: unknown; refresh_token_expire_in?: unknown;
      } | null;
      if (!response.ok || typeof payload?.access_token !== "string" || typeof payload.refresh_token !== "string") {
        throw new Error("shopee_refresh_failed");
      }
      token = {
        ...token,
        accessToken: payload.access_token,
        refreshToken: payload.refresh_token,
        accessTokenExpiresAt: Timestamp.fromMillis(Date.now() + (typeof payload.expire_in === "number" ? payload.expire_in : 14_400) * 1000),
        ...(typeof payload.refresh_token_expire_in === "number"
          ? { refreshTokenExpiresAt: Timestamp.fromMillis(Date.now() + payload.refresh_token_expire_in * 1000) }
          : {}),
      };
      await tokenRef.set({
        accessToken: token.accessToken,
        refreshToken: token.refreshToken,
        accessTokenExpiresAt: token.accessTokenExpiresAt,
        ...(token.refreshTokenExpiresAt ? { refreshTokenExpiresAt: token.refreshTokenExpiresAt } : {}),
        updatedAt: Timestamp.now(),
      }, { merge: true });
    }

    if (token.accessTokenExpiresAt?.toMillis && token.accessTokenExpiresAt.toMillis() < Date.now() + 90_000) {
      await refreshToken();
    }

    async function signedGet<T>(path: string, params: Record<string, string>) {
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(path, apiConfig.apiHost);
      url.searchParams.set("partner_id", apiConfig.partnerId);
      url.searchParams.set("timestamp", String(timestamp));
      url.searchParams.set("access_token", token.accessToken);
      url.searchParams.set("shop_id", String(shopId));
      url.searchParams.set("sign", signature(apiConfig.partnerId, path, timestamp, apiConfig.partnerKey, token.accessToken, String(shopId)));
      Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
      const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
      const payload = await response.json().catch(() => null) as ShopeeEnvelope<T> | null;
      if (!response.ok || !payload || payload.error) {
        const error = new Error("shopee_api_error");
        Object.assign(error, { requestId: payload?.request_id, shopeeError: payload?.error, shopeeMessage: payload?.message });
        throw error;
      }
      return payload.response;
    }

    async function getWithTokenRecovery<T>(path: string, params: Record<string, string>) {
      try {
        return await signedGet<T>(path, params);
      } catch (error) {
        if (!isInvalidAccessToken(error)) throw error;
        await refreshToken();
        return signedGet<T>(path, params);
      }
    }

    type OrderListResponse = { order_list?: Array<{ order_sn: string; order_status?: string }>; more?: boolean; next_cursor?: string };
    const listParams: Record<string, string> = {
      time_range_field: "create_time",
      time_from: String(timeFrom),
      time_to: String(timeTo),
      page_size: "50",
    };
    if (status) listParams.order_status = status;
    if (cursor) listParams.cursor = cursor;
    const listed = await getWithTokenRecovery<OrderListResponse>(ORDER_LIST_PATH, listParams);
    const orderList = listed?.order_list ?? [];
    const orderSns = orderList.map((entry) => entry.order_sn).filter((orderSn) => typeof orderSn === "string" && orderSn.length > 0);

    type OrderDetailResponse = { order_list?: OrderDetail[] };
    let orderDetails: OrderDetail[] = [];
    if (orderSns.length) {
      const details = await getWithTokenRecovery<OrderDetailResponse>(ORDER_DETAIL_PATH, {
        order_sn_list: orderSns.join(","),
        response_optional_fields: "item_list,package_list,shipping_carrier",
      });
      orderDetails = details?.order_list ?? [];
    }

    const detailsByOrderSn = new Map(orderDetails.map((order) => [String(order.order_sn ?? ""), order]));
    const orders = orderList.map((listedOrder) => {
      const order = detailsByOrderSn.get(listedOrder.order_sn);
      return {
        orderSn: listedOrder.order_sn,
        status: String(order?.order_status ?? listedOrder.order_status ?? "UNKNOWN"),
        createTime: typeof order?.create_time === "number" ? order.create_time : null,
        totalAmount: typeof order?.total_amount === "number" ? order.total_amount : null,
        currency: String(order?.currency ?? "IDR"),
        shippingCarrier: String(order?.package_list?.[0]?.shipping_carrier ?? order?.shipping_carrier ?? ""),
        packageNumber: String(order?.package_list?.[0]?.package_number ?? ""),
        trackingNumber: String(order?.package_list?.[0]?.tracking_number ?? order?.tracking_number ?? ""),
        items: (order?.item_list ?? []).map((item) => ({
          name: String(item.item_name ?? "Produk"),
          variant: String(item.model_name ?? ""),
          quantity: typeof item.model_quantity_purchased === "number" ? item.model_quantity_purchased : 0,
          price: typeof item.model_discounted_price === "number" ? item.model_discounted_price : null,
          sku: String(item.model_sku ?? item.item_sku ?? ""),
        })),
      };
    });

    return Response.json({
      orders,
      more: listed?.more === true,
      nextCursor: typeof listed?.next_cursor === "string" ? listed.next_cursor : "",
      timeFrom,
      timeTo,
      status: status ?? "ALL",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const shopeeError = error && typeof error === "object" && "shopeeError" in error ? String(error.shopeeError ?? "") : "";
    const shopeeMessage = error && typeof error === "object" && "shopeeMessage" in error ? String(error.shopeeMessage ?? "").slice(0, 240) : "";
    const requestId = error && typeof error === "object" && "requestId" in error ? String(error.requestId ?? "") : "";
    const reason = error instanceof Error && error.message === "shopee_refresh_failed" ? "shopee_refresh_failed"
      : error instanceof Error && error.message === "shopee_api_error" ? "shopee_api_error"
        : "orders_load_failed";
    return Response.json({ error: reason, ...(shopeeError ? { shopeeError } : {}), ...(shopeeMessage ? { shopeeMessage } : {}), ...(requestId ? { requestId } : {}) }, { status: 502 });
  }
}
