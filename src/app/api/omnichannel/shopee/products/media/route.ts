import { createHmac } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getShopeeEnvironmentConfig, getShopeeShopTokenDocumentId, type ShopeeEnvironment } from "@/modules/omnichannel/shopee/config";

export const runtime = "nodejs";

function sign(partnerId: string, path: string, timestamp: number, partnerKey: string, accessToken: string, shopId: number) {
  return createHmac("sha256", partnerKey).update(`${partnerId}${path}${timestamp}${accessToken}${shopId}`).digest("hex");
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const file = form?.get("image");
  const shopIdValue = form?.get("shopId");
  const environment: ShopeeEnvironment = form?.get("environment") === "live" ? "live" : "sandbox";
  const config = getShopeeEnvironmentConfig(environment);
  if (!config) return Response.json({ error: "shopee_setup_incomplete" }, { status: 503 });
  const apiConfig = config;
  if (!(file instanceof File) || typeof shopIdValue !== "string" || !/^\d+$/.test(shopIdValue)) {
    return Response.json({ error: "invalid_image_request" }, { status: 400 });
  }
  const imageFile = file;
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size < 1 || file.size > 10 * 1024 * 1024) {
    return Response.json({ error: "invalid_image_file" }, { status: 400 });
  }
  const authorization = request.headers.get("authorization") ?? "";
  const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!idToken) return Response.json({ error: "unauthorized" }, { status: 401 });
  const shopId = Number(shopIdValue);

  try {
    const identity = await verifyFirebaseIdToken(idToken);
    const db = getAdminDb();
    const userSnapshot = await db.collection("users").doc(identity.uid).get();
    const user = userSnapshot.data();
    if (!userSnapshot.exists || user?.status !== "active" || typeof user.companyId !== "string" || !user.companyId) {
      return Response.json({ error: "workspace_unavailable" }, { status: 403 });
    }
    const tokenRef = db.collection("omnichannel_shopee_tokens").doc(getShopeeShopTokenDocumentId(user.companyId, shopId, environment));
    const tokenSnapshot = await tokenRef.get();
    if (!tokenSnapshot.exists) return Response.json({ error: "shop_not_connected" }, { status: 404 });
    let token = tokenSnapshot.data() as { companyId: string; shopId: number; environment?: ShopeeEnvironment; accessToken: string; refreshToken: string; accessTokenExpiresAt?: Timestamp };
    if (token.companyId !== user.companyId || token.shopId !== shopId || (token.environment ?? "sandbox") !== environment || !token.accessToken || !token.refreshToken) {
      return Response.json({ error: "shop_not_connected" }, { status: 404 });
    }

    async function refreshToken() {
      const path = "/api/v2/auth/access_token/get";
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(path, apiConfig.apiHost);
      url.searchParams.set("partner_id", apiConfig.partnerId);
      url.searchParams.set("timestamp", String(timestamp));
      url.searchParams.set("sign", createHmac("sha256", apiConfig.partnerKey).update(`${apiConfig.partnerId}${path}${timestamp}`).digest("hex"));
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ partner_id: Number(apiConfig.partnerId), shop_id: shopId, refresh_token: token.refreshToken }),
        cache: "no-store", signal: AbortSignal.timeout(12_000) });
      const data = await response.json().catch(() => null) as { access_token?: unknown; refresh_token?: unknown; expire_in?: unknown; refresh_token_expire_in?: unknown } | null;
      if (!response.ok || typeof data?.access_token !== "string" || typeof data.refresh_token !== "string") throw new Error("shopee_refresh_failed");
      token = { ...token, accessToken: data.access_token, refreshToken: data.refresh_token,
        accessTokenExpiresAt: Timestamp.fromMillis(Date.now() + (typeof data.expire_in === "number" ? data.expire_in : 14_400) * 1000) };
      await tokenRef.set({ accessToken: token.accessToken, refreshToken: token.refreshToken, accessTokenExpiresAt: token.accessTokenExpiresAt,
        ...(typeof data.refresh_token_expire_in === "number" ? { refreshTokenExpiresAt: Timestamp.fromMillis(Date.now() + data.refresh_token_expire_in * 1000) } : {}), updatedAt: Timestamp.now() }, { merge: true });
    }

    if (token.accessTokenExpiresAt?.toMillis && token.accessTokenExpiresAt.toMillis() < Date.now() + 90_000) await refreshToken();
    const path = "/api/v2/media_space/upload_image";
    async function upload() {
      const timestamp = Math.floor(Date.now() / 1000);
      const url = new URL(path, apiConfig.apiHost);
      url.searchParams.set("partner_id", apiConfig.partnerId);
      url.searchParams.set("timestamp", String(timestamp));
      url.searchParams.set("access_token", token.accessToken);
      url.searchParams.set("shop_id", String(shopId));
      url.searchParams.set("sign", sign(apiConfig.partnerId, path, timestamp, apiConfig.partnerKey, token.accessToken, shopId));
      const uploadForm = new FormData();
      uploadForm.append("image", imageFile, imageFile.name);
      const response = await fetch(url, { method: "POST", body: uploadForm, cache: "no-store", signal: AbortSignal.timeout(25_000) });
      const data = await response.json().catch(() => null) as { error?: string; message?: string; request_id?: string; response?: { image_info?: { image_id?: string; image_url?: string } } } | null;
      if (!response.ok || !data || data.error || !data.response?.image_info?.image_id) {
        const error = new Error("shopee_image_upload_failed") as Error & { shopeeError?: string; shopeeMessage?: string; requestId?: string };
        error.shopeeError = data?.error; error.shopeeMessage = data?.message?.slice(0, 240); error.requestId = data?.request_id;
        throw error;
      }
      return data;
    }
    let result;
    try { result = await upload(); }
    catch (error) {
      const code = error && typeof error === "object" && "shopeeError" in error ? String(error.shopeeError ?? "").toLowerCase() : "";
      if (!["invalid_access_token", "invalid_acceess_token", "error_auth"].includes(code)) throw error;
      await refreshToken();
      result = await upload();
    }
    return Response.json({ imageId: result.response?.image_info?.image_id, imageUrl: result.response?.image_info?.image_url ?? "" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const apiError = error as Error & { shopeeError?: string; shopeeMessage?: string; requestId?: string };
    return Response.json({ error: error instanceof Error ? error.message : "shopee_image_upload_failed",
      ...(apiError.shopeeError ? { shopeeError: apiError.shopeeError } : {}), ...(apiError.shopeeMessage ? { shopeeMessage: apiError.shopeeMessage } : {}),
      ...(apiError.requestId ? { requestId: apiError.requestId } : {}) }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
