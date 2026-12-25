import { createHmac } from "node:crypto";
import { Timestamp, type DocumentReference } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getShopeeEnvironmentConfig, type ShopeeEnvironment } from "@/modules/omnichannel/shopee/config";

export const runtime = "nodejs";

type ShopToken = {
  companyId: string; shopId: number; environment?: ShopeeEnvironment; accessToken: string; refreshToken: string;
  accessTokenExpiresAt?: Timestamp; shopName?: string; updatedAt?: Timestamp;
};

type ShopeeConfig = { partnerId: string; partnerKey: string; apiHost: string };

function sign(partnerId: string, path: string, timestamp: number, partnerKey: string, accessToken: string, shopId: string) {
  return createHmac("sha256", partnerKey).update(`${partnerId}${path}${timestamp}${accessToken}${shopId}`).digest("hex");
}

async function refreshShopToken(token: ShopToken, config: ShopeeConfig) {
  const path = "/api/v2/auth/access_token/get";
  const timestamp = Math.floor(Date.now() / 1000);
  const url = new URL(path, config.apiHost);
  url.searchParams.set("partner_id", config.partnerId);
  url.searchParams.set("timestamp", String(timestamp));
  url.searchParams.set("sign", createHmac("sha256", config.partnerKey).update(`${config.partnerId}${path}${timestamp}`).digest("hex"));
  try {
    const response = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partner_id: Number(config.partnerId), shop_id: token.shopId, refresh_token: token.refreshToken }),
      cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    const payload = await response.json().catch(() => null) as { access_token?: unknown; refresh_token?: unknown; expire_in?: unknown } | null;
    if (!response.ok || typeof payload?.access_token !== "string" || typeof payload.refresh_token !== "string") return null;
    return {
      ...token,
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token,
      accessTokenExpiresAt: Timestamp.fromMillis(Date.now() + (typeof payload.expire_in === "number" ? payload.expire_in : 14_400) * 1000),
    };
  } catch {
    return null;
  }
}

async function resolveShopName(token: ShopToken, environment: ShopeeEnvironment, tokenRef: DocumentReference) {
  const environmentConfig = getShopeeEnvironmentConfig(environment);
  if (!environmentConfig) return "";
  const config: ShopeeConfig = environmentConfig;
  if (token.accessTokenExpiresAt && token.accessTokenExpiresAt.toMillis() <= Date.now() + 60_000) {
    const refreshed = await refreshShopToken(token, config);
    if (refreshed) {
      token = refreshed;
      await tokenRef.set({ accessToken: refreshed.accessToken, refreshToken: refreshed.refreshToken, accessTokenExpiresAt: refreshed.accessTokenExpiresAt, updatedAt: Timestamp.now() }, { merge: true });
    }
  }
  const path = "/api/v2/shop/get_shop_info";
  const timestamp = Math.floor(Date.now() / 1000);
  const url = new URL(path, config.apiHost);
  url.searchParams.set("partner_id", config.partnerId);
  url.searchParams.set("timestamp", String(timestamp));
  url.searchParams.set("access_token", token.accessToken);
  url.searchParams.set("shop_id", String(token.shopId));
  url.searchParams.set("sign", sign(config.partnerId, path, timestamp, config.partnerKey, token.accessToken, String(token.shopId)));
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    const payload = await response.json().catch(() => null) as { shop_name?: unknown; response?: { shop_name?: unknown } } | null;
    const shopName = typeof payload?.shop_name === "string" ? payload.shop_name : payload?.response?.shop_name;
    return response.ok && typeof shopName === "string" ? shopName.trim() : "";
  } catch {
    return "";
  }
}

export async function GET(request: Request) {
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

    const snapshot = await db.collection("omnichannel_shopee_tokens")
      .where("companyId", "==", user.companyId)
      .get();
    const shops = await Promise.all(snapshot.docs.map(async (entry) => {
      const data = entry.data() as ShopToken;
      const environment: ShopeeEnvironment = data.environment === "live" ? "live" : "sandbox";
      let shopName = typeof data.shopName === "string" ? data.shopName.trim() : "";
      if (!shopName && data.accessToken && data.refreshToken && Number.isSafeInteger(data.shopId)) {
        shopName = await resolveShopName(data, environment, entry.ref);
        if (shopName) await entry.ref.set({ shopName, updatedAt: Timestamp.now() }, { merge: true });
      }
      const updatedAt = data.updatedAt && typeof data.updatedAt.toDate === "function"
        ? data.updatedAt.toDate().toISOString()
        : null;
      return {
        shopId: String(data.shopId ?? ""),
        name: shopName || "Toko Shopee",
        environment,
        updatedAt,
      };
    }));
    return Response.json({ shops }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "invalid_session" }, { status: 401 });
  }
}
