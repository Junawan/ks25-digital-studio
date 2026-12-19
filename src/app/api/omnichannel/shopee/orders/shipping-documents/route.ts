import { createHmac } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getShopeeEnvironmentConfig, getShopeeShopTokenDocumentId, type ShopeeEnvironment } from "@/modules/omnichannel/shopee/config";

export const runtime = "nodejs";
type ShippingOrder = { orderSn: string; packageNumber?: string; trackingNumber?: string; documentType?: string; status?: string };
type ShopToken = { companyId: string; shopId: number; environment?: ShopeeEnvironment; accessToken: string; refreshToken: string; accessTokenExpiresAt?: Timestamp };
type FailedDocument = { order_sn?: string; fail_error?: string; fail_message?: string; package_number?: string };
type ShopeeError = Error & { shopeeError?: string; shopeeMessage?: string; requestId?: string; resultList?: FailedDocument[] };
const paths = {
  prepare: "/api/v2/logistics/get_shipping_document_parameter",
  create: "/api/v2/logistics/create_shipping_document",
  result: "/api/v2/logistics/get_shipping_document_result",
  download: "/api/v2/logistics/download_shipping_document",
} as const;
const TRACKING_NUMBER_PATH = "/api/v2/logistics/get_tracking_number";
function sign(partnerId: string, path: string, timestamp: number, key: string, accessToken: string, shopId: string) {
  return createHmac("sha256", key).update(`${partnerId}${path}${timestamp}${accessToken}${shopId}`).digest("hex");
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { shopId?: unknown; environment?: unknown; action?: unknown; orders?: unknown } | null;
  if (!body || typeof body.action !== "string" || !Object.hasOwn(paths, body.action)) return Response.json({ error: "unsupported_shipping_document_action" }, { status: 400 });
  const action = body.action as keyof typeof paths;
  const orders = Array.isArray(body.orders) ? body.orders as ShippingOrder[] : [];
  if (orders.length < 1 || orders.length > 50 || orders.some((order) => !order || typeof order.orderSn !== "string" || !order.orderSn || order.orderSn.length > 64
    || (order.packageNumber !== undefined && (typeof order.packageNumber !== "string" || order.packageNumber.length > 100))
    || (order.trackingNumber !== undefined && (typeof order.trackingNumber !== "string" || order.trackingNumber.length > 100))
    || (order.status !== undefined && !["READY_TO_SHIP", "PROCESSED", "SHIPPED", "TO_CONFIRM_RECEIVE"].includes(order.status))
    || (order.documentType !== undefined && !["NORMAL_AIR_WAYBILL", "THERMAL_AIR_WAYBILL", "NORMAL_JOB_AIR_WAYBILL", "THERMAL_JOB_AIR_WAYBILL", "THERMAL_UNPACKAGED_LABEL"].includes(order.documentType)))) {
    return Response.json({ error: "invalid_shipping_document_orders" }, { status: 400 });
  }
  if ((action === "create" || action === "download") && orders.some((order) => !order.documentType)) return Response.json({ error: "shipping_document_type_required" }, { status: 400 });
  const environment: ShopeeEnvironment = body.environment === "live" ? "live" : "sandbox";
  const config = getShopeeEnvironmentConfig(environment);
  if (!config) return Response.json({ error: "shopee_setup_incomplete" }, { status: 503 });
  const apiConfig = config;
  const shopId = typeof body.shopId === "string" && /^\d+$/.test(body.shopId) ? Number(body.shopId) : NaN;
  if (!Number.isSafeInteger(shopId)) return Response.json({ error: "invalid_shop" }, { status: 400 });
  const authorization = request.headers.get("authorization") ?? "";
  const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!idToken) return Response.json({ error: "unauthorized" }, { status: 401 });

  try {
    const identity = await verifyFirebaseIdToken(idToken);
    const db = getAdminDb();
    const userSnapshot = await db.collection("users").doc(identity.uid).get();
    const user = userSnapshot.data();
    if (!userSnapshot.exists || user?.status !== "active" || typeof user.companyId !== "string" || !user.companyId) return Response.json({ error: "workspace_unavailable" }, { status: 403 });
    const tokenRef = db.collection("omnichannel_shopee_tokens").doc(getShopeeShopTokenDocumentId(user.companyId, shopId, environment));
    const tokenSnapshot = await tokenRef.get();
    if (!tokenSnapshot.exists) return Response.json({ error: "shop_not_connected" }, { status: 404 });
    let token = tokenSnapshot.data() as ShopToken;
    if (token.companyId !== user.companyId || token.shopId !== shopId || (token.environment ?? "sandbox") !== environment || !token.accessToken || !token.refreshToken) return Response.json({ error: "shop_not_connected" }, { status: 404 });
    async function refresh() {
      const path = "/api/v2/auth/access_token/get";
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(path, apiConfig.apiHost);
      url.searchParams.set("partner_id", apiConfig.partnerId); url.searchParams.set("timestamp", String(timestamp));
      url.searchParams.set("sign", createHmac("sha256", apiConfig.partnerKey).update(`${apiConfig.partnerId}${path}${timestamp}`).digest("hex"));
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ partner_id: Number(apiConfig.partnerId), shop_id: shopId, refresh_token: token.refreshToken }), cache: "no-store", signal: AbortSignal.timeout(12000) });
      const data = await response.json().catch(() => null) as { access_token?: unknown; refresh_token?: unknown; expire_in?: unknown } | null;
      if (!response.ok || typeof data?.access_token !== "string" || typeof data.refresh_token !== "string") throw new Error("shopee_refresh_failed");
      token = { ...token, accessToken: data.access_token, refreshToken: data.refresh_token, accessTokenExpiresAt: Timestamp.fromMillis(Date.now() + (typeof data.expire_in === "number" ? data.expire_in : 14400) * 1000) };
      await tokenRef.set({ accessToken: token.accessToken, refreshToken: token.refreshToken, accessTokenExpiresAt: token.accessTokenExpiresAt, updatedAt: Timestamp.now() }, { merge: true });
    }
    async function call(path: string, payload: unknown, raw = false) {
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(path, apiConfig.apiHost);
      url.searchParams.set("partner_id", apiConfig.partnerId); url.searchParams.set("timestamp", String(timestamp));
      url.searchParams.set("access_token", token.accessToken); url.searchParams.set("shop_id", String(shopId));
      url.searchParams.set("sign", sign(apiConfig.partnerId, path, timestamp, apiConfig.partnerKey, token.accessToken, String(shopId)));
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), cache: "no-store", signal: AbortSignal.timeout(20000) });
      if (raw) {
        const contentType = response.headers.get("content-type") ?? "application/pdf";
        const bytes = await response.arrayBuffer();
        if (!response.ok || contentType.includes("application/json")) {
          const result = contentType.includes("application/json")
            ? JSON.parse(new TextDecoder().decode(bytes)) as { error?: string; message?: string; request_id?: string }
            : null;
          const error = new Error(result?.error ? "shopee_api_error" : "shopee_document_download_failed") as ShopeeError;
          error.shopeeError = result?.error;
          error.shopeeMessage = result?.message?.slice(0, 220);
          error.requestId = result?.request_id;
          throw error;
        }
        return { bytes, contentType };
      }
      const result = await response.json().catch(() => null) as { error?: string; message?: string; request_id?: string; response?: { result_list?: FailedDocument[] } | unknown; result_list?: FailedDocument[] } | null;
      if (!response.ok || !result || result.error) {
        const error = new Error("shopee_api_error") as ShopeeError;
        error.shopeeError = result?.error; error.shopeeMessage = result?.message?.slice(0, 220); error.requestId = result?.request_id;
        const responseBody = result?.response && typeof result.response === "object" ? result.response as { result_list?: FailedDocument[] } : null;
        const failures = result?.result_list ?? responseBody?.result_list;
        if (Array.isArray(failures)) error.resultList = failures.slice(0, 50).map((entry) => ({
          ...(entry.order_sn ? { order_sn: String(entry.order_sn).slice(0, 64) } : {}),
          ...(entry.fail_error ? { fail_error: String(entry.fail_error).slice(0, 100) } : {}),
          ...(entry.fail_message ? { fail_message: String(entry.fail_message).slice(0, 240) } : {}),
          ...(entry.package_number ? { package_number: String(entry.package_number).slice(0, 100) } : {}),
        }));
        throw error;
      }
      return result;
    }
    async function getTrackingNumber(order: ShippingOrder) {
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(TRACKING_NUMBER_PATH, apiConfig.apiHost);
      url.searchParams.set("partner_id", apiConfig.partnerId); url.searchParams.set("timestamp", String(timestamp));
      url.searchParams.set("access_token", token.accessToken); url.searchParams.set("shop_id", String(shopId));
      url.searchParams.set("sign", sign(apiConfig.partnerId, TRACKING_NUMBER_PATH, timestamp, apiConfig.partnerKey, token.accessToken, String(shopId)));
      url.searchParams.set("order_sn", order.orderSn);
      if (order.packageNumber) url.searchParams.set("package_number", order.packageNumber);
      const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12000) });
      const result = await response.json().catch(() => null) as { error?: string; message?: string; request_id?: string; response?: { tracking_number?: string } } | null;
      if (!response.ok || !result || result.error) {
        const error = new Error("shopee_api_error") as ShopeeError;
        error.shopeeError = result?.error; error.shopeeMessage = result?.message?.slice(0, 220); error.requestId = result?.request_id;
        throw error;
      }
      return result.response?.tracking_number?.trim() ?? "";
    }
    async function performAction() {
      if (action !== "create") {
        const orderList = orders.map((order) => ({ order_sn: order.orderSn,
          ...(order.packageNumber ? { package_number: order.packageNumber } : {}),
          ...(order.documentType ? { shipping_document_type: order.documentType } : {}),
        }));
        return call(paths[action], { order_list: orderList }, action === "download");
      }
      const orderList = await Promise.all(orders.map(async (order) => {
        const row = { order_sn: order.orderSn,
          ...(order.packageNumber ? { package_number: order.packageNumber } : {}),
          ...(order.documentType ? { shipping_document_type: order.documentType } : {}),
        };
        if (["PROCESSED", "SHIPPED", "TO_CONFIRM_RECEIVE"].includes(order.status ?? "")) {
          const trackingNumber = await getTrackingNumber(order);
          if (!trackingNumber) {
            const error = new Error("shopee_api_error") as ShopeeError;
            error.shopeeError = "tracking_number_unavailable";
            error.shopeeMessage = `Shopee belum mengembalikan nomor resi untuk pesanan ${order.orderSn}. Periksa pengaturan pengiriman di Seller Center lalu coba lagi.`;
            throw error;
          }
          return { ...row, tracking_number: trackingNumber };
        }
        return row;
      }));
      return call(paths.create, { order_list: orderList });
    }
    if (token.accessTokenExpiresAt?.toMillis && token.accessTokenExpiresAt.toMillis() < Date.now() + 90000) await refresh();
    try {
      const result = await performAction();
      if (action === "download") {
        const file = result as { bytes: ArrayBuffer; contentType: string };
        return new Response(file.bytes, { headers: { "Content-Type": file.contentType, "Content-Disposition": "attachment; filename=shopee-airway-bill.pdf", "Cache-Control": "no-store" } });
      }
      return Response.json({ result: (result as { response?: unknown }).response ?? {}, requestId: (result as { request_id?: string }).request_id ?? "" }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      const apiError = error as ShopeeError;
      const isAuth = ["invalid_access_token", "invalid_acceess_token", "error_auth"].includes(String(apiError.shopeeError ?? "").toLowerCase());
      if (isAuth) {
        await refresh();
        const result = await performAction();
        if (action === "download") {
          const file = result as { bytes: ArrayBuffer; contentType: string };
          return new Response(file.bytes, { headers: { "Content-Type": file.contentType, "Content-Disposition": "attachment; filename=shopee-airway-bill.pdf", "Cache-Control": "no-store" } });
        }
        return Response.json({ result: (result as { response?: unknown }).response ?? {}, requestId: (result as { request_id?: string }).request_id ?? "" }, { headers: { "Cache-Control": "no-store" } });
      }
      throw error;
    }
  } catch (error) {
    const apiError = error as ShopeeError;
    const reason = error instanceof Error && error.message === "shopee_refresh_failed" ? "shopee_refresh_failed"
      : error instanceof Error && error.message === "shopee_document_download_failed" ? "shopee_document_download_failed" : "shopee_api_error";
    return Response.json({ error: reason, ...(apiError.shopeeError ? { shopeeError: apiError.shopeeError } : {}),
      ...(apiError.shopeeMessage ? { shopeeMessage: apiError.shopeeMessage } : {}), ...(apiError.requestId ? { requestId: apiError.requestId } : {}),
      ...(apiError.resultList ? { resultList: apiError.resultList } : {}) }, { status: 502 });
  }
}
