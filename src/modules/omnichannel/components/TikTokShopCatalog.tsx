"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, Pencil, RefreshCw, Store } from "lucide-react";
import { useAuth } from "@/core/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import TikTokConnectButton from "./TikTokConnectButton";
import type { ShopeeEnvironment } from "../shopee/config";
import TikTokProductEditor from "./TikTokProductEditor";

interface TikTokShop { shopId: string; name: string; region: string; sellerType: string }
interface TikTokProduct {
  productId: string;
  title: string;
  status: string;
  skus: Array<{ id: string; sellerSku: string; price: unknown; stock: number | null; inventory: Array<{ warehouseId: string; quantity: number }> }>;
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    ACTIVATE: "Aktif", DRAFT: "Draft", PENDING: "Ditinjau", FAILED: "Gagal ditinjau",
    SELLER_DEACTIVATED: "Dinonaktifkan penjual", PLATFORM_DEACTIVATED: "Dinonaktifkan platform",
    FREEZE: "Dibekukan", DELETED: "Dihapus", SCHEDULED: "Terjadwal",
  };
  return labels[status] ?? (status || "Status tidak diketahui");
}

export default function TikTokShopCatalog({ configured, environment }: { configured: boolean; environment: ShopeeEnvironment }) {
  const { user } = useAuth();
  const [shops, setShops] = useState<TikTokShop[]>([]);
  const [selectedShopId, setSelectedShopId] = useState("");
  const [products, setProducts] = useState<TikTokProduct[]>([]);
  const [nextPageToken, setNextPageToken] = useState("");
  const [totalCount, setTotalCount] = useState(0);
  const [loadingShops, setLoadingShops] = useState(false);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [inventoryLookupAvailable, setInventoryLookupAvailable] = useState(true);
  const [editingProduct, setEditingProduct] = useState<TikTokProduct | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const environmentShops = shops.filter((shop) => {
    const isSandbox = /^SANDBOX(?:_|$)/i.test(shop.name);
    return environment === "sandbox" ? isSandbox : !isSandbox;
  });
  const activeShopId = environmentShops.some((shop) => shop.shopId === selectedShopId) ? selectedShopId : environmentShops[0]?.shopId ?? "";

  const requestHeaders = useCallback(async () => ({ Authorization: `Bearer ${await user!.getIdToken()}`, "Content-Type": "application/json" }), [user]);

  const loadShops = useCallback(async () => {
    if (!user) return;
    setLoadingShops(true);
    setError("");
    try {
      const response = await fetch("/api/omnichannel/tiktok/shops", { headers: await requestHeaders(), cache: "no-store" });
      const result = await response.json().catch(() => null) as { shops?: TikTokShop[]; warning?: string; error?: string } | null;
      if (!response.ok) throw new Error(result?.error ?? "Daftar toko TikTok gagal dimuat.");
      const loaded = Array.isArray(result?.shops) ? result.shops : [];
      setShops(loaded);
      setWarning(result?.warning ?? "");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Daftar toko TikTok gagal dimuat.");
    } finally {
      setLoadingShops(false);
    }
  }, [requestHeaders, user]);

  useEffect(() => { void Promise.resolve().then(() => loadShops()); }, [loadShops]);

  async function loadProducts(pageToken = "", append = false) {
    if (!user || !activeShopId) return;
    setLoadingProducts(true);
    setError("");
    try {
      const response = await fetch("/api/omnichannel/tiktok/products", {
        method: "POST",
        headers: await requestHeaders(),
        body: JSON.stringify({ shopId: activeShopId, pageToken, status: "ALL" }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => null) as { products?: TikTokProduct[]; totalCount?: number; nextPageToken?: string; inventoryLookupAvailable?: boolean; error?: string; providerCode?: string; requestId?: string } | null;
      if (!response.ok) {
        const reason = result?.providerCode ? ` (kode ${result.providerCode})` : "";
        const request = result?.requestId ? ` · ID ${result.requestId}` : "";
        throw new Error(`${result?.error === "tiktok_shop_not_authorized" ? "Toko belum tersinkron. Segarkan daftar toko." : "Produk TikTok gagal dimuat"}${reason}${request}`);
      }
      const loaded = Array.isArray(result?.products) ? result.products : [];
      setProducts((current) => append ? [...current, ...loaded] : loaded);
      setTotalCount(Number(result?.totalCount ?? loaded.length));
      setNextPageToken(result?.nextPageToken ?? "");
      setInventoryLookupAvailable(result?.inventoryLookupAvailable !== false);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Produk TikTok gagal dimuat.");
    } finally {
      setLoadingProducts(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => {
      setProducts([]);
      setNextPageToken("");
      if (activeShopId) void loadProducts();
    });
    // loadProducts is intentionally called only when the selected shop changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeShopId]);
  const activeShop = environmentShops.find((shop) => shop.shopId === activeShopId);

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Store className="h-4 w-4 text-emerald-700" />
        <span className="font-medium">Toko TikTok Shop · {environment === "sandbox" ? "Test / Sandbox" : "Live"}</span>
        {environmentShops.length > 0 && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">{environmentShops.length} terhubung</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        {environmentShops.length > 1 && <select aria-label="Pilih toko TikTok Shop" className="h-9 rounded-lg border bg-background px-3 text-sm" value={activeShopId} onChange={(event) => setSelectedShopId(event.target.value)}>
          {environmentShops.map((shop) => <option key={shop.shopId} value={shop.shopId}>{shop.name} · {shop.shopId}</option>)}
        </select>}
        <Button type="button" variant="outline" size="sm" onClick={() => void loadShops()} disabled={!configured || loadingShops}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loadingShops ? "animate-spin" : ""}`} />Segarkan toko
        </Button>
      </div>
    </div>

    {!configured && <div className="rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-950">Pengujian dapat memakai akun uji Development Shop meskipun aplikasi belum terbit. Konfigurasi koneksi belum terbaca pada deployment ini; tambahkan empat variabel TikTok di Vercel lalu redeploy. Tombol koneksi tersedia di tab Kanal.</div>}
    {configured && loadingShops && <p className="text-sm text-muted-foreground">Memeriksa toko TikTok yang sudah diotorisasi…</p>}
    {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    {warning && !error && <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">Sebagian koneksi TikTok perlu diperiksa: {warning}</p>}

    {configured && !loadingShops && environmentShops.length === 0 && <div className="rounded-xl border border-dashed p-5">
      <p className="mb-3 text-sm text-muted-foreground">{shops.length ? `Belum ada toko TikTok Shop untuk mode ${environment === "sandbox" ? "Test / Sandbox" : "Live"}.` : "Belum ada toko TikTok Shop yang terhubung ke ruang kerja ini."}</p>
      <TikTokConnectButton />
    </div>}

    {activeShop && <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3 text-sm">
        <div><p className="font-semibold">{activeShop.name}</p><p className="text-xs text-muted-foreground">ID {activeShop.shopId} · {activeShop.region || "Wilayah tidak tersedia"} · Terhubung</p></div>
        <Button type="button" variant="outline" size="sm" onClick={() => void loadProducts()} disabled={loadingProducts}>
          {loadingProducts ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}Muat ulang katalog
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{totalCount} produk ditemukan di TikTok Shop</p>
      {products.length ? <div className="space-y-2">
        {products.map((product) => <article key={product.productId} className="rounded-xl border p-4">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-medium">{product.title}</h3><p className="mt-1 text-xs text-muted-foreground">ID {product.productId}</p></div><div className="flex items-center gap-2"><span className="rounded-full bg-muted px-2 py-1 text-xs">{statusLabel(product.status)}</span><Button type="button" variant="outline" size="sm" onClick={() => { setEditorKey((key) => key + 1); setEditingProduct(product); }}><Pencil className="mr-1.5 h-3.5 w-3.5" />Kelola</Button></div></div>
          {product.skus.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{product.skus.map((sku, index) => <span key={sku.id || `${product.productId}-${index}`} className="rounded-lg bg-muted/60 px-2.5 py-1.5 text-xs text-muted-foreground">{sku.sellerSku || `SKU ${index + 1}`}{sku.price !== null && sku.price !== undefined ? ` · ${String(sku.price)}` : ""}{sku.stock !== null ? ` · Stok ${sku.stock}` : ""}</span>)}</div>}
        </article>)}
        {nextPageToken && <div className="pt-2 text-center"><Button type="button" variant="outline" onClick={() => void loadProducts(nextPageToken, true)} disabled={loadingProducts}>{loadingProducts && <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />}Muat halaman berikutnya</Button></div>}
      </div> : !loadingProducts && <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">Belum ada produk yang dikembalikan untuk status produk ini.</p>}
      {!inventoryLookupAvailable && <p className="text-xs text-amber-800">TikTok Shop tidak mengembalikan detail stok gudang. Harga produk tetap dapat dikelola; perubahan stok memerlukan data gudang dari API.</p>}
    </>}
    <TikTokProductEditor key={editorKey} open={Boolean(editingProduct)} onOpenChange={(next) => { if (!next) setEditingProduct(null); }} product={editingProduct} shopId={activeShopId} onSaved={() => { if (activeShopId) void loadProducts(); }} />
  </div>;
}
