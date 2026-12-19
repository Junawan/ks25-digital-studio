import { createHmac } from "node:crypto";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getShopeeEnvironmentConfig, getShopeeShopTokenDocumentId, type ShopeeEnvironment } from "@/modules/omnichannel/shopee/config";

export const runtime = "nodejs";

type PushConfig = { callback_url?: string; push_config_on_list?: number[]; push_config_off_list?: number[]; live_push_status?: string };
type ShopeeResponse = { error?: string; message?: string; request_id?: string; response?: PushConfig };

function sign(partnerId: string, path: string, timestamp: number, key: string) {
  return createHmac("sha256", key).update(`${partnerId}${path}${timestamp}`).digest("hex");
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { action?: unknown; environment?: unknown; shopId?: unknown } | null;
  if (!body || !["get", "enable"].includes(String(body.action))) return Response.json({ error: "invalid_request" }, { status: 400 });
  const environment: ShopeeEnvironment = body.environment === "live" ? "live" : "sandbox";
  const config = getShopeeEnvironmentConfig(environment);
  if (!config) return Response.json({ error: "shopee_setup_incomplete" }, { status: 503 });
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
    if (!userSnapshot.exists || user?.status !== "active" || typeof user.companyId !== "string" || !user.companyId) {
      return Response.json({ error: "workspace_unavailable" }, { status: 403 });
    }
    const tokenSnapshot = await db.collection("omnichannel_shopee_tokens")
      .doc(getShopeeShopTokenDocumentId(user.companyId, shopId, environment)).get();
    if (!tokenSnapshot.exists || tokenSnapshot.data()?.companyId !== user.companyId) return Response.json({ error: "shop_not_connected" }, { status: 404 });

    const path = body.action === "get" ? "/api/v2/push/get_app_push_config" : "/api/v2/push/set_app_push_config";
    const timestamp = Math.floor(Date.now() / 1000);
    const url = new URL(path, config.apiHost);
    url.searchParams.set("partner_id", config.partnerId);
    url.searchParams.set("timestamp", String(timestamp));
    url.searchParams.set("sign", sign(config.partnerId, path, timestamp, config.partnerKey));
    let callbackUrl = "";
    if (body.action === "enable") {
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://www.ks25studio.web.id";
      const parsedBase = new URL(baseUrl);
      if (parsedBase.protocol !== "https:") return Response.json({ error: "https_callback_required" }, { status: 503 });
      callbackUrl = new URL("/api/omnichannel/shopee/webhook", parsedBase).toString();
    }
    const response = await fetch(url, {
      method: body.action === "get" ? "GET" : "POST",
      ...(body.action === "enable" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ callback_url: callbackUrl, set_push_config_on: [3, 4, 9, 12] }) } : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    const result = await response.json().catch(() => null) as ShopeeResponse | null;
    if (!response.ok || !result || result.error) {
      return Response.json({ error: "shopee_push_config_failed", shopeeError: result?.error, shopeeMessage: result?.message?.slice(0, 220), requestId: result?.request_id }, { status: 502 });
    }
    return Response.json({ config: result.response ?? {}, requestId: result.request_id ?? "", callbackUrl }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Shopee push configuration failed:", error);
    return Response.json({ error: "push_config_request_failed" }, { status: 500 });
  }
}
