import { apiResponse, getCompanyId, listCompanyTokens, syncAuthorizedShops } from "@/modules/omnichannel/tiktok/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const companyId = await getCompanyId(request);
    const tokens = await listCompanyTokens(companyId);
    const results = await Promise.all(tokens.map(async (token) => {
      try {
        const shops = await syncAuthorizedShops(token);
        return shops.map(({ id, name, region, sellerType }) => ({ shopId: id, name, region, sellerType }));
      } catch (error) {
        return [{ error: error instanceof Error ? error.message.split(":").slice(0, 2).join(":") : "tiktok_api_error" }];
      }
    }));
    const shops = results.flat();
    const errors = shops.flatMap((shop) => "error" in shop ? [shop.error] : []);
    return Response.json({ shops: shops.filter((shop) => !("error" in shop)), ...(errors.length ? { warning: errors[0] } : {}) }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    return apiResponse(message === "unauthorized" ? message : message === "workspace_unavailable" ? message : "tiktok_shop_lookup_failed",
      message === "unauthorized" ? 401 : message === "workspace_unavailable" ? 403 : 500);
  }
}
