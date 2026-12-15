export function getShopeeSandboxConfig() {
  const partnerId = process.env.SHOPEE_PARTNER_ID?.trim() ?? "";
  const partnerKey = process.env.SHOPEE_PARTNER_KEY?.trim() ?? "";
  const redirectUri = process.env.SHOPEE_REDIRECT_URI?.trim() ?? "";
  if (!/^\d+$/.test(partnerId) || !partnerKey || !redirectUri) return null;
  let callback: URL;
  try { callback = new URL(redirectUri); } catch { return null; }
  if (callback.protocol !== "https:" && callback.hostname !== "localhost") return null;
  if (callback.pathname !== "/api/omnichannel/shopee/callback") return null;
  return { partnerId, partnerKey, redirectUri: callback.toString() };
}
