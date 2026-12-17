export type ShopeeEnvironment = "sandbox" | "live";

export interface ShopeeEnvironmentConfig {
  environment: ShopeeEnvironment;
  partnerId: string;
  partnerKey: string;
  redirectUri: string;
  apiHost: string;
}

const API_HOSTS: Record<ShopeeEnvironment, string> = {
  sandbox: "https://openplatform.sandbox.test-stable.shopee.sg",
  live: "https://partner.shopeemobile.com",
};

export function getShopeeEnvironmentConfig(environment: ShopeeEnvironment): ShopeeEnvironmentConfig | null {
  const prefix = environment === "live" ? "SHOPEE_LIVE_" : "SHOPEE_";
  const partnerId = process.env[`${prefix}PARTNER_ID`]?.trim() ?? "";
  const partnerKey = process.env[`${prefix}PARTNER_KEY`]?.trim() ?? "";
  const redirectValue = process.env[`${prefix}REDIRECT_URI`]?.trim() ?? "";
  if (!/^\d+$/.test(partnerId) || !partnerKey || !redirectValue) return null;

  let callback: URL;
  try { callback = new URL(redirectValue); } catch { return null; }
  if (callback.protocol !== "https:" && callback.hostname !== "localhost") return null;
  if (callback.pathname !== "/api/omnichannel/shopee/callback") return null;

  return {
    environment,
    partnerId,
    partnerKey,
    redirectUri: callback.toString(),
    apiHost: API_HOSTS[environment],
  };
}

export function getShopeeEnvironmentAvailability() {
  return {
    sandbox: Boolean(getShopeeEnvironmentConfig("sandbox")),
    live: Boolean(getShopeeEnvironmentConfig("live")),
  };
}

export function getShopeeShopTokenDocumentId(companyId: string, shopId: number, environment: ShopeeEnvironment) {
  // Keep existing sandbox connections readable without migrating their records.
  return environment === "sandbox"
    ? `${companyId}_${shopId}`
    : `${companyId}_live_${shopId}`;
}
