import { apiResponse, callTikTokApi, ensureFreshToken, getCompanyId, listCompanyTokens } from "@/modules/omnichannel/tiktok/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ProductDetailResponse {
  data?: { product?: Record<string, unknown> } & Record<string, unknown>;
  request_id?: string;
}

function usablePrice(value: unknown) {
  if (value && typeof value === "object") {
    const price = value as Record<string, unknown>;
    const amount = price.amount ?? price.sale_price ?? price.original_price;
    return amount === undefined || amount === null ? null : String(amount);
  }
  return typeof value === "string" || typeof value === "number" ? String(value) : null;
}

export async function POST(request: Request) {
  try {
    const companyId = await getCompanyId(request);
    const body = await request.json().catch(() => null) as { shopId?: unknown; productId?: unknown } | null;
    if (!body || typeof body.shopId !== "string" || !/^\d{5,30}$/.test(body.shopId)
      || typeof body.productId !== "string" || !/^\d{5,30}$/.test(body.productId)) return apiResponse("invalid_request", 400);

    const tokens = await listCompanyTokens(companyId);
    const owner = tokens.find((token) => token.shops.some((shop) => shop.id === body.shopId));
    const shop = owner?.shops.find((entry) => entry.id === body.shopId);
    if (!owner || !shop) return apiResponse("tiktok_shop_not_authorized", 404);
    await ensureFreshToken(owner);

    const result = await callTikTokApi<ProductDetailResponse>({
      path: `/product/202309/products/${body.productId}`,
      accessToken: owner.accessToken,
      shopCipher: shop.cipher,
    });
    const product = result.data?.product ?? result.data;
    const skus = Array.isArray(product?.skus) ? product.skus : [];
    return Response.json({
      productId: body.productId,
      skus: skus.flatMap((entry) => {
        if (!entry || typeof entry !== "object") return [];
        const sku = entry as Record<string, unknown>;
        if (typeof sku.id !== "string") return [];
        return [{ id: sku.id, price: usablePrice(sku.price) }];
      }),
      requestId: result.request_id ?? "",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    if (message === "unauthorized" || message === "workspace_unavailable") return apiResponse(message, message === "unauthorized" ? 401 : 403);
    const [, providerCode, requestId] = message.split(":");
    return Response.json({ error: "tiktok_product_detail_failed", providerCode: providerCode ?? "unknown", requestId: requestId ?? "" }, {
      status: 502, headers: { "Cache-Control": "no-store" },
    });
  }
}
