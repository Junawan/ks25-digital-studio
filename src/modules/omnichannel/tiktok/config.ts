const CALLBACK_PATH = "/api/omnichannel/tiktok/callback";

export interface TikTokShopConfig {
  appKey: string;
  appSecret: string;
  authorizationUrl: string;
  redirectUri: string;
}

export function getTikTokShopConfig(): TikTokShopConfig | null {
  const appKey = process.env.TIKTOK_APP_KEY?.trim() ?? "";
  const appSecret = process.env.TIKTOK_APP_SECRET?.trim() ?? "";
  const authorizationValue = process.env.TIKTOK_AUTHORIZATION_URL?.trim() ?? "";
  const redirectValue = process.env.TIKTOK_REDIRECT_URI?.trim() ?? "";
  if (!appKey || !appSecret || !authorizationValue || !redirectValue) return null;

  try {
    const authorizationUrl = new URL(authorizationValue);
    const redirectUri = new URL(redirectValue);
    if (authorizationUrl.protocol !== "https:" || !(authorizationUrl.hostname === "services.tiktokshop.com"
      || (authorizationUrl.hostname.startsWith("services.") && authorizationUrl.hostname.endsWith(".tiktokshop.com")))) return null;
    if (!authorizationUrl.pathname.endsWith("/open/authorize") || !authorizationUrl.searchParams.has("service_id")) return null;
    if (redirectUri.protocol !== "https:" || redirectUri.pathname !== CALLBACK_PATH) return null;
    return { appKey, appSecret, authorizationUrl: authorizationUrl.toString(), redirectUri: redirectUri.toString() };
  } catch {
    return null;
  }
}

export function isTikTokShopConfigured() {
  return Boolean(getTikTokShopConfig());
}
