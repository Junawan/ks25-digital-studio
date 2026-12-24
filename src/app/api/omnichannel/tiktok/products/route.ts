import { apiResponse, ensureFreshToken, getCompanyId, listCompanyTokens, callTikTokApi } from "@/modules/omnichannel/tiktok/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ProductSearchResponse {
  data?: { products?: Array<Record<string, unknown>>; total_count?: number; next_page_token?: string };
  request_id?: string;
}
interface InventorySearchResponse {
  data?: { inventory?: Array<{ product_id?: string; skus?: Array<{ id?: string; warehouse_inventory?: Array<{ warehouse_id?: string; available_quantity?: number }> }> }> };
}

export async function POST(request: Request) {
  try {
    const companyId = await getCompanyId(request);
    const body = await request.json().catch(() => null) as { shopId?: unknown; pageToken?: unknown; status?: unknown } | null;
    if (!body || typeof body.shopId !== "string" || !/^\d{5,30}$/.test(body.shopId)
      || (body.pageToken !== undefined && (typeof body.pageToken !== "string" || body.pageToken.length > 4096))) {
      return apiResponse("invalid_request", 400);
    }
    const status = typeof body.status === "string" && ["ALL", "DRAFT", "PENDING", "FAILED", "ACTIVATE", "SELLER_DEACTIVATED", "PLATFORM_DEACTIVATED", "FREEZE", "DELETED", "SCHEDULED"].includes(body.status)
      ? body.status : "ALL";
    const tokens = await listCompanyTokens(companyId);
    const owner = tokens.find((token) => token.shops.some((shop) => shop.id === body.shopId));
    if (!owner) return apiResponse("tiktok_shop_not_authorized", 404);
    const shop = owner.shops.find((entry) => entry.id === body.shopId);
    if (!shop) return apiResponse("tiktok_shop_not_authorized", 404);
    await ensureFreshToken(owner);
    const path = "/product/202309/products/search";
    const searchBody: Record<string, unknown> = { status, locale: "id-ID" };
    const query: Record<string, string> = { page_size: "50" };
    if (typeof body.pageToken === "string" && body.pageToken) query.page_token = body.pageToken;
    const result = await callTikTokApi<ProductSearchResponse>({ path, accessToken: owner.accessToken, shopCipher: shop.cipher, query, body: searchBody });
    const products = Array.isArray(result.data?.products) ? result.data.products : [];
    const inventoryBySku = new Map<string, Array<{ warehouseId: string; quantity: number }>>();
    let inventoryLookupAvailable = products.length === 0;
    if (products.length) {
      try {
        const inventoryResult = await callTikTokApi<InventorySearchResponse>({
          path: "/product/202309/inventory/search",
          accessToken: owner.accessToken,
          shopCipher: shop.cipher,
          body: { product_ids: products.map((product) => String(product.id ?? "")).filter(Boolean) },
        });
        inventoryLookupAvailable = true;
        for (const productInventory of inventoryResult.data?.inventory ?? []) {
          for (const sku of productInventory.skus ?? []) {
            if (!sku.id) continue;
            inventoryBySku.set(sku.id, (sku.warehouse_inventory ?? []).flatMap((warehouse) => warehouse.warehouse_id ? [{
              warehouseId: warehouse.warehouse_id,
              quantity: Number(warehouse.available_quantity ?? 0),
            }] : []));
          }
        }
      } catch {
        inventoryLookupAvailable = false;
      }
    }
    return Response.json({
      products: products.map((product) => ({
        productId: String(product.id ?? ""),
        title: String(product.title ?? product.product_name ?? "Produk TikTok"),
        status: String(product.status ?? ""),
        skus: Array.isArray(product.skus) ? product.skus.map((sku) => {
          const item = sku as Record<string, unknown>;
          const id = String(item.id ?? "");
          return { id, sellerSku: String(item.seller_sku ?? ""),
            price: item.price && typeof item.price === "object" ? (item.price as Record<string, unknown>).amount ?? null : null,
            stock: Array.isArray(item.inventory) ? (item.inventory as Array<Record<string, unknown>>).reduce((sum, inventory) => sum + (Number(inventory.quantity) || 0), 0) : null,
            inventory: inventoryBySku.get(id) ?? [] };
        }) : [],
        createTime: product.create_time ?? null,
        updateTime: product.update_time ?? null,
      })),
      totalCount: Number(result.data?.total_count ?? products.length),
      nextPageToken: typeof result.data?.next_page_token === "string" ? result.data.next_page_token : "",
      requestId: result.request_id ?? "",
      inventoryLookupAvailable,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    if (message === "unauthorized" || message === "workspace_unavailable") {
      return apiResponse(message, message === "unauthorized" ? 401 : 403);
    }
    const parts = message.split(":");
    return Response.json({ error: "tiktok_product_read_failed", providerCode: parts[1] ?? "unknown", requestId: parts[2] ?? "" }, {
      status: 502, headers: { "Cache-Control": "no-store" },
    });
  }
}
