import { apiResponse, callTikTokApi, ensureFreshToken, getCompanyId, listCompanyTokens, TikTokApiError } from "@/modules/omnichannel/tiktok/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ApiPayload = { data?: { errors?: Array<{ code?: number | string; message?: string }> }; request_id?: string };

export async function POST(request: Request) {
  let pricesSaved = false;
  try {
    const companyId = await getCompanyId(request);
    const body = await request.json().catch(() => null) as {
      shopId?: unknown;
      productId?: unknown;
      prices?: unknown;
      inventory?: unknown;
    } | null;
    if (!body || typeof body.shopId !== "string" || !/^\d{5,30}$/.test(body.shopId)
      || typeof body.productId !== "string" || !/^\d{5,30}$/.test(body.productId)) return apiResponse("invalid_request", 400);

    const tokens = await listCompanyTokens(companyId);
    const owner = tokens.find((token) => token.shops.some((shop) => shop.id === body.shopId));
    const shop = owner?.shops.find((entry) => entry.id === body.shopId);
    if (!owner || !shop) return apiResponse("tiktok_shop_not_authorized", 404);
    await ensureFreshToken(owner);

    const prices = Array.isArray(body.prices) ? body.prices : [];
    const inventory = Array.isArray(body.inventory) ? body.inventory : [];
    if (!prices.length && !inventory.length) return apiResponse("no_product_changes", 400);
    if (prices.length > 100 || prices.some((entry) => !entry || typeof entry !== "object"
      || !/^\d{5,30}$/.test(String((entry as { skuId?: unknown }).skuId))
      || !Number.isFinite(Number((entry as { amount?: unknown }).amount)) || Number((entry as { amount?: unknown }).amount) <= 0)) {
      return apiResponse("invalid_price_updates", 400);
    }
    if (inventory.length > 100 || inventory.some((entry) => !entry || typeof entry !== "object"
      || !/^\d{5,30}$/.test(String((entry as { skuId?: unknown }).skuId))
      || !/^\d{5,30}$/.test(String((entry as { warehouseId?: unknown }).warehouseId))
      || !Number.isSafeInteger(Number((entry as { quantity?: unknown }).quantity))
      || Number((entry as { quantity?: unknown }).quantity) < 0 || Number((entry as { quantity?: unknown }).quantity) > 999999)) {
      return apiResponse("invalid_inventory_updates", 400);
    }

    const results: Record<string, unknown> = {};
    if (prices.length) {
      const result = await callTikTokApi<ApiPayload>({
        path: `/product/202309/products/${body.productId}/prices/update`,
        accessToken: owner.accessToken,
        shopCipher: shop.cipher,
        body: { skus: prices.map((entry) => {
          const row = entry as { skuId: string; amount: number | string };
          return { id: row.skuId, price: { amount: String(row.amount), currency: "IDR" } };
        }) },
      });
      if (result.data?.errors?.length) throw new Error(`tiktok_api_validation:${result.data.errors.map((error) => error.message ?? error.code ?? "price update failed").join("; ")}:${result.request_id ?? ""}`);
      results.prices = result.data ?? {};
      pricesSaved = true;
    }
    if (inventory.length) {
      const bySku = new Map<string, Array<{ warehouse_id: string; quantity: number }>>();
      for (const entry of inventory as Array<{ skuId: string; warehouseId: string; quantity: number }>) {
        const warehouseRows = bySku.get(entry.skuId) ?? [];
        warehouseRows.push({ warehouse_id: entry.warehouseId, quantity: entry.quantity });
        bySku.set(entry.skuId, warehouseRows);
      }
      const result = await callTikTokApi<ApiPayload>({
        path: `/product/202309/products/${body.productId}/inventory/update`,
        accessToken: owner.accessToken,
        shopCipher: shop.cipher,
        body: { sku_warehouse_stock_update_mode: "INCREMENTAL", skus: [...bySku].map(([id, rows]) => ({ id, inventory: rows })) },
      });
      if (result.data?.errors?.length) throw new Error(`tiktok_api_validation:${result.data.errors.map((error) => error.message ?? error.code ?? "inventory update failed").join("; ")}:${result.request_id ?? ""}`);
      results.inventory = result.data ?? {};
    }
    return Response.json({ success: true, results }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    if (message === "unauthorized" || message === "workspace_unavailable") return apiResponse(message, message === "unauthorized" ? 401 : 403);
    if (error instanceof TikTokApiError) {
      return Response.json({
        error: "tiktok_product_update_failed",
        providerCode: error.providerCode,
        providerMessage: error.message.slice(0, 500),
        requestId: error.requestId,
        partialApplied: pricesSaved,
      }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }
    const [kind, code, requestId] = message.split(":");
    const providerMessage = kind === "tiktok_api_validation" ? code : "TikTok Shop menolak perubahan. Periksa izin aplikasi dan coba lagi.";
    return Response.json({ error: "tiktok_product_update_failed", providerCode: kind === "tiktok_api_validation" ? "validation" : code ?? "unknown",
      providerMessage: providerMessage?.slice(0, 500) ?? "", requestId: kind === "tiktok_api_validation" ? requestId ?? "" : "", partialApplied: pricesSaved },
      { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
