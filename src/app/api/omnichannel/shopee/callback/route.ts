import { createHmac } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { getShopeeEnvironmentConfig, getShopeeShopTokenDocumentId } from "@/modules/omnichannel/shopee/config";
import { getShopeeStateEnvironment, verifyShopeeState } from "@/modules/omnichannel/shopee/state";

export const runtime = "nodejs";

const TOKEN_PATH = "/api/v2/auth/token/get";

function callbackError(appOrigin: string, reason: string) {
  const target = new URL("/omnichannel", appOrigin);
  target.searchParams.set("shopee", "error");
  target.searchParams.set("reason", reason);
  return Response.redirect(target, 303);
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code") ?? "";
  const shopIdRaw = requestUrl.searchParams.get("shop_id") ?? "";
  const state = requestUrl.searchParams.get("state") ?? "";
  const environment = getShopeeStateEnvironment(state);
  if (!environment) return Response.json({ error: "invalid_oauth_state" }, { status: 400 });
  const config = getShopeeEnvironmentConfig(environment);
  if (!config) return Response.json({ error: "shopee_setup_incomplete" }, { status: 503 });
  const appOrigin = new URL(config.redirectUri).origin;
  const stateData = verifyShopeeState(state, config.partnerKey);
  if (!stateData) return callbackError(appOrigin, "invalid_or_expired_state");
  if (!code || code.length > 512 || !/^\d+$/.test(shopIdRaw)) return callbackError(appOrigin, "authorization_incomplete");

  const shopId = Number(shopIdRaw);
  if (!Number.isSafeInteger(shopId)) return callbackError(appOrigin, "invalid_shop");

  try {
    const timestamp = Math.floor(Date.now() / 1000);
    const sign = createHmac("sha256", config.partnerKey)
      .update(`${config.partnerId}${TOKEN_PATH}${timestamp}`)
      .digest("hex");
    const tokenUrl = new URL(TOKEN_PATH, config.apiHost);
    tokenUrl.searchParams.set("partner_id", config.partnerId);
    tokenUrl.searchParams.set("timestamp", String(timestamp));
    tokenUrl.searchParams.set("sign", sign);

    const tokenResponse = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, shop_id: shopId, partner_id: Number(config.partnerId) }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    const tokenPayload = await tokenResponse.json().catch(() => null) as {
      access_token?: unknown; refresh_token?: unknown; expire_in?: unknown; refresh_token_expire_in?: unknown; shop_id?: unknown; error?: unknown;
    } | null;
    if (!tokenResponse.ok || !tokenPayload || typeof tokenPayload.access_token !== "string"
      || typeof tokenPayload.refresh_token !== "string") {
      console.error("Shopee token exchange failed", { environment, status: tokenResponse.status, error: tokenPayload?.error });
      return callbackError(appOrigin, "token_exchange_failed");
    }

    const expiresIn = typeof tokenPayload.expire_in === "number" ? tokenPayload.expire_in : 4 * 60 * 60;
    const refreshExpiresIn = typeof tokenPayload.refresh_token_expire_in === "number" ? tokenPayload.refresh_token_expire_in : 30 * 24 * 60 * 60;
    const resolvedShopId = typeof tokenPayload.shop_id === "number" ? tokenPayload.shop_id : shopId;
    const docId = getShopeeShopTokenDocumentId(stateData.companyId, resolvedShopId, environment);
    await getAdminDb().collection("omnichannel_shopee_tokens").doc(docId).set({
      companyId: stateData.companyId,
      shopId: resolvedShopId,
      authorizedBy: stateData.userId,
      environment,
      accessToken: tokenPayload.access_token,
      refreshToken: tokenPayload.refresh_token,
      accessTokenExpiresAt: Timestamp.fromMillis(Date.now() + expiresIn * 1000),
      refreshTokenExpiresAt: Timestamp.fromMillis(Date.now() + refreshExpiresIn * 1000),
      updatedAt: Timestamp.now(),
    }, { merge: true });

    const target = new URL("/omnichannel", appOrigin);
    target.searchParams.set("shopee", "connected");
    target.searchParams.set("environment", environment);
    return Response.redirect(target, 303);
  } catch (error) {
    console.error("Shopee callback failed", { environment, error: error instanceof Error ? error.message : "unknown error" });
    return callbackError(appOrigin, "callback_failed");
  }
}
