import { createHmac } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getShopeeEnvironmentConfig, type ShopeeEnvironment } from "@/modules/omnichannel/shopee/config";

export const runtime = "nodejs";

type ShopToken = {
  companyId: string; shopId: number; environment?: ShopeeEnvironment; accessToken: string; refreshToken: string;
  accessTokenExpiresAt?: Timestamp; shopName?: string; updatedAt?: Timestamp;
};

function sign(partnerId: string, path: string, timestamp: number, partnerKey: string, accessToken: string, shopId: string) {
  return createHmac("sha256", partnerKey).update(`${partnerId}${path}${timestamp}${accessToken}${shopId}`).digest("hex");
}

async function resolveShopName(token: ShopToken, environment: ShopeeEnvironment) {
  const config = getShopeeEnvironmentConfig(environment);
  if (!config) return "";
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
    const payload = await response.json().catch(() => null) as { response?: { shop_name?: unknown } } | null;
    return response.ok && typeof payload?.response?.shop_name === "string" ? payload.response.shop_name.trim() : "";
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
        shopName = await resolveShopName(data, environment);
        if (shopName) await entry.ref.set({ shopName, updatedAt: Timestamp.now() }, { merge: true });
      }
      const updatedAt = data.updatedAt && typeof data.updatedAt.toDate === "function"
        ? data.updatedAt.toDate().toISOString()
        : null;
      return {
        shopId: String(data.shopId ?? ""),
        name: shopName || `Toko Shopee ${String(data.shopId ?? "")}`,
        environment,
        updatedAt,
      };
    }));
    return Response.json({ shops }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "invalid_session" }, { status: 401 });
  }
}
