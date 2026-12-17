import { createHmac } from "node:crypto";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getShopeeEnvironmentConfig, type ShopeeEnvironment } from "@/modules/omnichannel/shopee/config";
import { createShopeeState } from "@/modules/omnichannel/shopee/state";

export const runtime = "nodejs";

const AUTH_PATH = "/api/v2/shop/auth_partner";
export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { environment?: unknown } | null;
  const environment: ShopeeEnvironment = body?.environment === "live" ? "live" : "sandbox";
  const config = getShopeeEnvironmentConfig(environment);
  if (!config) return Response.json({ error: "shopee_setup_incomplete" }, { status: 503 });

  const authorization = request.headers.get("authorization") ?? "";
  const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!idToken) return Response.json({ error: "unauthorized" }, { status: 401 });

  try {
    const identity = await verifyFirebaseIdToken(idToken);
    const userSnapshot = await getAdminDb().collection("users").doc(identity.uid).get();
    const user = userSnapshot.data();
    if (!userSnapshot.exists || user?.status !== "active" || typeof user.companyId !== "string" || !user.companyId) {
      return Response.json({ error: "workspace_unavailable" }, { status: 403 });
    }

    const state = createShopeeState(identity.uid, user.companyId, environment, config.partnerKey);
    const timestamp = Math.floor(Date.now() / 1000);
    const sign = createHmac("sha256", config.partnerKey)
      .update(`${config.partnerId}${AUTH_PATH}${timestamp}`)
      .digest("hex");
    const redirect = new URL(config.redirectUri);
    redirect.searchParams.set("state", state);
    const authUrl = new URL(AUTH_PATH, config.apiHost);
    authUrl.searchParams.set("partner_id", config.partnerId);
    authUrl.searchParams.set("timestamp", String(timestamp));
    authUrl.searchParams.set("sign", sign);
    authUrl.searchParams.set("redirect", redirect.toString());
    return Response.json({ url: authUrl.toString() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "invalid_session" }, { status: 401 });
  }
}
