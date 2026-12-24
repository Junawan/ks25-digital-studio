import { createHmac } from "node:crypto";
import type { DocumentData, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getTikTokShopConfig } from "./config";

export interface TikTokShopRecord {
  id: string;
  cipher: string;
  name: string;
  region: string;
  sellerType: string;
}

export interface TikTokTokenRecord {
  ref: QueryDocumentSnapshot<DocumentData>;
  data: DocumentData;
  accessToken: string;
  refreshToken: string;
  shops: TikTokShopRecord[];
}

export class TikTokApiError extends Error {
  constructor(
    message: string,
    readonly providerCode: string,
    readonly requestId: string,
  ) {
    super(message);
    this.name = "TikTokApiError";
  }
}

export function apiResponse(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function getCompanyId(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!idToken) throw new Error("unauthorized");
  const identity = await verifyFirebaseIdToken(idToken);
  const user = await getAdminDb().collection("users").doc(identity.uid).get();
  const data = user.data();
  if (!user.exists || data?.status !== "active" || typeof data.companyId !== "string" || !data.companyId) {
    throw new Error("workspace_unavailable");
  }
  return data.companyId as string;
}

function signRequest(path: string, params: Record<string, string>, body: string, secret: string) {
  const canonical = Object.keys(params).filter((key) => key !== "sign" && key !== "access_token")
    .sort().map((key) => `${key}${params[key]}`).join("");
  const payload = `${secret}${path}${canonical}${body}${secret}`;
  return createHmac("sha256", secret).update(payload).digest("hex");
}

export async function callTikTokApi<T>(options: {
  path: string;
  accessToken: string;
  shopCipher?: string;
  query?: Record<string, string>;
  body?: Record<string, unknown>;
}) {
  const config = getTikTokShopConfig();
  if (!config) throw new Error("tiktok_setup_incomplete");
  const params: Record<string, string> = {
    app_key: config.appKey,
    timestamp: String(Math.floor(Date.now() / 1000)),
    version: "202309",
  };
  if (options.shopCipher) params.shop_cipher = options.shopCipher;
  if (options.query) Object.assign(params, options.query);
  const bodyText = options.body ? JSON.stringify(options.body) : "";
  params.sign = signRequest(options.path, params, bodyText, config.appSecret);
  const url = new URL(`https://open-api.tiktokglobalshop.com${options.path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method: options.body ? "POST" : "GET",
    headers: {
      "x-tts-access-token": options.accessToken,
      "content-type": "application/json",
    },
    ...(options.body ? { body: bodyText } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  const payload = await response.json().catch(() => null) as (T & { code?: number; message?: string; request_id?: string }) | null;
  if (!response.ok || !payload || payload.code !== 0) {
    const code = payload?.code === undefined ? "provider_error" : String(payload.code);
    throw new TikTokApiError(
      typeof payload?.message === "string" ? payload.message : "TikTok Shop menolak permintaan ini.",
      code,
      typeof payload?.request_id === "string" ? payload.request_id : "",
    );
  }
  return payload;
}

function mapShops(value: unknown): TikTokShopRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const shop = entry as Record<string, unknown>;
    if (typeof shop.id !== "string" || typeof shop.cipher !== "string") return [];
    return [{
      id: shop.id,
      cipher: shop.cipher,
      name: typeof shop.name === "string" ? shop.name : shop.id,
      region: typeof shop.region === "string" ? shop.region : "",
      sellerType: typeof shop.seller_type === "string" ? shop.seller_type : "",
    }];
  });
}

export async function listCompanyTokens(companyId: string): Promise<TikTokTokenRecord[]> {
  const snapshot = await getAdminDb().collection("omnichannel_tiktok_tokens")
    .where("companyId", "==", companyId).get();
  return snapshot.docs.flatMap((ref) => {
    const data = ref.data();
    if (typeof data.accessToken !== "string" || typeof data.refreshToken !== "string") return [];
    return [{ ref, data, accessToken: data.accessToken, refreshToken: data.refreshToken,
      shops: mapShops(data.shops) }];
  });
}

export async function refreshTikTokToken(token: TikTokTokenRecord) {
  const config = getTikTokShopConfig();
  if (!config) throw new Error("tiktok_setup_incomplete");
  const url = new URL("https://auth.tiktok-shops.com/api/v2/token/refresh");
  url.searchParams.set("app_key", config.appKey);
  url.searchParams.set("app_secret", config.appSecret);
  url.searchParams.set("refresh_token", token.refreshToken);
  url.searchParams.set("grant_type", "refresh_token");
  const response = await fetch(url, {
    method: "GET",
    headers: { accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  const payload = await response.json().catch(() => null) as {
    code?: number;
    data?: { access_token?: string; refresh_token?: string; access_token_expire_in?: number; refresh_token_expire_in?: number };
  } | null;
  if (!response.ok || payload?.code !== 0 || !payload.data?.access_token || !payload.data.refresh_token) {
    throw new Error(`tiktok_refresh:${payload?.code ?? "provider_error"}`);
  }
  const now = Date.now();
  const updated = {
    accessToken: payload.data.access_token,
    refreshToken: payload.data.refresh_token,
    accessTokenExpiresAt: typeof payload.data.access_token_expire_in === "number" ? now + payload.data.access_token_expire_in * 1000 : null,
    refreshTokenExpiresAt: typeof payload.data.refresh_token_expire_in === "number" ? now + payload.data.refresh_token_expire_in * 1000 : null,
    updatedAt: new Date(now),
  };
  await token.ref.ref.update(updated);
  token.accessToken = updated.accessToken;
  token.refreshToken = updated.refreshToken;
  token.data = { ...token.data, ...updated };
}

export async function ensureFreshToken(token: TikTokTokenRecord) {
  const expiresAt = typeof token.data.accessTokenExpiresAt === "number" ? token.data.accessTokenExpiresAt : 0;
  if (!expiresAt || expiresAt < Date.now() + 2 * 60 * 1000) await refreshTikTokToken(token);
}

export async function syncAuthorizedShops(token: TikTokTokenRecord) {
  await ensureFreshToken(token);
  const path = "/authorization/202309/shops";
  const response = await callTikTokApi<{ data?: { shops?: Array<Record<string, unknown>> } }>({ path, accessToken: token.accessToken });
  const shops = mapShops(response.data?.shops);
  await token.ref.ref.update({ shops, shopsSyncedAt: new Date() });
  token.shops = shops;
  return shops;
}
