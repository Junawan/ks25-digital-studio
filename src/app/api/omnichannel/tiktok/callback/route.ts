import { createHash } from "node:crypto";
import { getAdminDb } from "@/core/firebase/admin";
import { getTikTokShopConfig } from "@/modules/omnichannel/tiktok/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface TokenResponse {
  code?: number;
  message?: string;
  data?: {
    access_token?: string;
    refresh_token?: string;
    open_id?: string;
    user_type?: number;
    access_token_expire_in?: number;
    refresh_token_expire_in?: number;
    granted_scopes?: string[];
  };
}

function redirectToModule(status: string, reason?: string) {
  const url = new URL("/omnichannel", process.env.NEXT_PUBLIC_APP_URL || "https://www.ks25studio.web.id");
  url.searchParams.set("tiktok", status);
  if (reason && /^[a-z0-9_-]{1,40}$/i.test(reason)) url.searchParams.set("tiktok_reason", reason);
  return new Response(null, {
    status: 303,
    headers: {
      Location: url.toString(),
      "Cache-Control": "no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export async function GET(request: Request) {
  const callbackUrl = new URL(request.url);
  const code = callbackUrl.searchParams.get("code") ?? callbackUrl.searchParams.get("auth_code");
  const state = callbackUrl.searchParams.get("state");
  const providerError = callbackUrl.searchParams.get("error");
  if (providerError) return redirectToModule("provider_denied");
  if (!code || code.length > 4096 || !state || state.length > 4096) return redirectToModule("callback_incomplete");

  const config = getTikTokShopConfig();
  if (!config) return redirectToModule("setup");
  if (callbackUrl.origin + callbackUrl.pathname !== config.redirectUri.replace(/\/$/, "")) {
    return redirectToModule("redirect_mismatch");
  }
  const db = getAdminDb();
  const stateHash = createHash("sha256").update(state).digest("hex");
  const stateRef = db.collection("omnichannel_tiktok_oauth_states").doc(stateHash);
  let session: { userId: string; companyId: string } | null = null;

  try {
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(stateRef);
      const data = snapshot.data();
      if (!snapshot.exists || !data || typeof data.userId !== "string" || typeof data.companyId !== "string"
        || typeof data.expiresAt !== "number" || data.expiresAt < Date.now()) throw new Error("invalid_oauth_state");
      session = { userId: data.userId, companyId: data.companyId };
      transaction.delete(stateRef);
    });
  } catch {
    return redirectToModule("state_invalid");
  }

  try {
    const tokenUrl = new URL("https://auth.tiktok-shops.com/api/v2/token/get");
    tokenUrl.searchParams.set("app_key", config.appKey);
    tokenUrl.searchParams.set("app_secret", config.appSecret);
    tokenUrl.searchParams.set("auth_code", code);
    tokenUrl.searchParams.set("grant_type", "authorized_code");
    const response = await fetch(tokenUrl, { method: "GET", cache: "no-store", signal: AbortSignal.timeout(15000) });
    const payload = await response.json().catch(() => null) as TokenResponse | null;
    const token = payload?.data;
    if (!response.ok || payload?.code !== 0 || !token
      || token.user_type !== 0 || !token.access_token || !token.refresh_token || !token.open_id) {
      const reason = payload?.code === undefined ? "no_provider_code" : `provider_code_${String(payload.code).replace(/[^0-9]/g, "").slice(0, 12) || "unknown"}`;
      return redirectToModule("token_failed", reason);
    }

    const activeSession = session as { userId: string; companyId: string } | null;
    if (!activeSession) return redirectToModule("state_invalid");
    const shopKey = createHash("sha256").update(`${activeSession.companyId}:${token.open_id}`).digest("hex");
    const now = Date.now();
    await db.collection("omnichannel_tiktok_tokens").doc(shopKey).set({
      userId: activeSession.userId,
      companyId: activeSession.companyId,
      openId: token.open_id,
      userType: token.user_type,
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      grantedScopes: Array.isArray(token.granted_scopes) ? token.granted_scopes : [],
      accessTokenExpiresAt: typeof token.access_token_expire_in === "number" ? now + token.access_token_expire_in * 1000 : null,
      refreshTokenExpiresAt: typeof token.refresh_token_expire_in === "number" ? now + token.refresh_token_expire_in * 1000 : null,
      updatedAt: new Date(now),
    }, { merge: true });
    return redirectToModule("connected");
  } catch {
    return redirectToModule("token_failed");
  }
}
