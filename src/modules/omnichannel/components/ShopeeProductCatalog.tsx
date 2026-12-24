"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, LoaderCircle, PackageSearch, Pencil, RefreshCw, Search } from "lucide-react";
import { useAuth } from "@/core/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import type { ShopeeEnvironment } from "../shopee/config";
import ShopeeProductEditor from "./ShopeeProductEditor";
import ShopeeBulkProductEditor from "./ShopeeBulkProductEditor";

interface ShopeeProduct {
  itemId: string;
  name: string;
  sku: string;
  status: string;
  price: number | null;
  stock: number | null;
  imageUrl: string;
  updatedAt: string | null;
}

interface CatalogResponse {
  products: ShopeeProduct[];
  totalCount: number;
  listedCount: number;
  detailCount: number;
  status: "NORMAL" | "BANNED" | "UNLIST" | "REVIEWING" | "SELLER_DELETE" | "SHOPEE_DELETE" | "ALL";
  diagnostics: { itemArrayKey: string; responseTotalCount: number | null };
  hasNextPage: boolean;
  nextOffset: number;
}

const formatPrice = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });

export default function ShopeeProductCatalog({ shopId, environment }: { shopId: string; environment: ShopeeEnvironment }) {
  const { user } = useAuth();
  const [products, setProducts] = useState<ShopeeProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [status, setStatus] = useState<CatalogResponse["status"]>("ALL");
  const [search, setSearch] = useState("");
  const [listedCount, setListedCount] = useState(0);
  const [detailCount, setDetailCount] = useState(0);
  const [diagnostics, setDiagnostics] = useState<CatalogResponse["diagnostics"]>({ itemArrayKey: "none", responseTotalCount: null });
  const [editingProduct, setEditingProduct] = useState<ShopeeProduct | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const visibleProducts = products.filter((product) => status === "ALL" || product.status === status);
  const filteredProducts = visibleProducts.filter((product) => {
    const query = search.trim().toLowerCase();
    return !query || product.name.toLowerCase().includes(query)
      || product.sku.toLowerCase().includes(query)
      || product.itemId.includes(query);
  });
  const selectedProducts = products.filter((product) => selectedItemIds.includes(product.itemId));
  const allVisibleSelected = filteredProducts.length > 0 && filteredProducts.every((product) => selectedItemIds.includes(product.itemId));
  const autoLoadStarted = useRef(false);

  const loadPage = useCallback(async (offset: number, append: boolean) => {
    if (!user || loading) return;
    setLoading(true);
    setError("");
    try {
      const idToken = await user.getIdToken();
      const response = await fetch("/api/omnichannel/shopee/products", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ shopId, offset, status, environment }),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null) as (CatalogResponse & { error?: string; shopeeError?: string; shopeeMessage?: string; requestId?: string }) | null;
      if (!response.ok || !payload || !Array.isArray(payload.products)) {
        const message = payload?.error === "shopee_api_error"
          ? `Shopee menolak permintaan katalog${payload.shopeeError ? `: ${payload.shopeeError}` : ""}${payload.shopeeMessage ? ` — ${payload.shopeeMessage}` : ""}${payload.requestId ? ` (ID ${payload.requestId})` : ""}.`
          : payload?.error === "shopee_refresh_failed"
            ? "Token Shopee perlu diotorisasi ulang."
            : "Katalog Shopee gagal dimuat.";
        throw new Error(message);
      }
      setProducts((current) => append ? [...current, ...payload.products] : payload.products);
      setTotalCount(payload.totalCount);
      setListedCount(payload.listedCount);
      setDetailCount(payload.detailCount);
      setDiagnostics(payload.diagnostics);
      setHasNextPage(payload.hasNextPage);
      setNextOffset(payload.nextOffset);
      setLoaded(true);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Katalog Shopee gagal dimuat.");
    } finally {
      setLoading(false);
    }
  }, [environment, loading, shopId, status, user]);

  useEffect(() => {
    if (!user || loaded || autoLoadStarted.current) return;
    autoLoadStarted.current = true;
    void loadPage(0, false);
  }, [loadPage, loaded, user]);

  return (
    <div className="mt-3 border-t border-emerald-100 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Katalog dibaca dari Shopee; data toko belum diubah.</p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-muted-foreground">Status produk
            <select className="ml-2 h-9 rounded-lg border bg-background px-2 text-sm text-foreground" value={status} onChange={(event) => setStatus(event.target.value as CatalogResponse["status"])}>
              <option value="ALL">Semua status</option>
              <option value="NORMAL">Aktif</option>
              <option value="BANNED">Diblokir</option>
              <option value="UNLIST">Tidak tayang</option>
              <option value="REVIEWING">Ditinjau</option>
              <option value="SELLER_DELETE">Dihapus seller</option>
              <option value="SHOPEE_DELETE">Dihapus Shopee</option>
            </select>
          </label>
          <Button type="button" variant="outline" size="sm" onClick={() => void loadPage(0, false)} disabled={loading || !user}>
          {loading ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : loaded ? <RefreshCw className="mr-2 h-4 w-4" /> : <PackageSearch className="mr-2 h-4 w-4" />}
          {loaded ? "Muat ulang katalog" : "Muat katalog produk"}
          </Button>
        </div>
      </div>
      <label className="relative mt-3 block max-w-lg text-xs text-muted-foreground">Cari produk yang sudah dimuat
        <Search className="absolute left-3 top-8 h-4 w-4" />
        <input className="mt-1 h-10 w-full rounded-lg border bg-background pl-9 pr-3 text-sm text-foreground" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nama produk, SKU, atau ID" />
      </label>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {loaded && <>
        <p className="mt-3 text-sm font-medium">{totalCount} produk ditemukan di toko</p>
        {filteredProducts.length > 0 && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white p-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={allVisibleSelected} onChange={(event) => {
              if (event.target.checked) {
                const next = [...new Set([...selectedItemIds, ...filteredProducts.map((product) => product.itemId)])];
                if (next.length > 20) { setError("Pembaruan massal dibatasi maksimal 20 produk sekaligus. Kurangi pilihan terlebih dahulu."); return; }
                setError(""); setSelectedItemIds(next);
              } else {
                const visibleIds = new Set(filteredProducts.map((product) => product.itemId));
                setSelectedItemIds((current) => current.filter((itemId) => !visibleIds.has(itemId)));
              }
            }} />
            Pilih produk yang tampil (maksimal 20 produk)
          </label>
          <div className="flex items-center gap-2">
            {selectedItemIds.length > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedItemIds([])}>Hapus pilihan</Button>}
            <Button type="button" size="sm" disabled={selectedProducts.length === 0} onClick={() => setBulkOpen(true)}>
              <Check className="mr-1.5 h-4 w-4" /> Edit massal ({selectedProducts.length})
            </Button>
          </div>
        </div>}
        {!products.length && listedCount > 0 && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-3 text-sm text-amber-900">Shopee mengembalikan {listedCount} ID produk, tetapi detail hanya tersedia untuk {detailCount}. Muat ulang katalog atau periksa koneksi {environment === "live" ? "Live" : "sandbox"}.</p>}
        {!products.length && listedCount === 0 && <div className="mt-2 rounded-lg bg-white px-3 py-3 text-sm text-muted-foreground"><p>API Shopee tidak mengembalikan produk untuk pilihan ini. Pastikan toko ini adalah toko yang diotorisasi pada lingkungan {environment === "live" ? "Live" : "sandbox"}.</p><p className="mt-2 text-xs">Diagnostik respons: daftar {diagnostics.itemArrayKey}; total dari API {diagnostics.responseTotalCount ?? "tidak dikirim"}; status diminta {status}; Shop ID {shopId}.</p></div>}
        {products.length > 0 && !visibleProducts.length && <p className="mt-2 rounded-lg bg-white px-3 py-3 text-sm text-muted-foreground">Tidak ada produk dengan status ini pada hasil katalog.</p>}
        {visibleProducts.length > 0 && !filteredProducts.length && <p className="mt-2 rounded-lg bg-white px-3 py-3 text-sm text-muted-foreground">Tidak ada produk yang cocok dengan pencarian.</p>}
        {filteredProducts.length > 0 && <ul className="mt-2 divide-y rounded-xl border bg-white">
          {filteredProducts.map((product) => (
            <li key={product.itemId} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="flex min-w-0 items-start gap-3">
                <input aria-label={`Pilih ${product.name}`} className="mt-1" type="checkbox" checked={selectedItemIds.includes(product.itemId)} onChange={(event) => {
                  if (event.target.checked) {
                    if (selectedItemIds.length >= 20) { setError("Pembaruan massal dibatasi maksimal 20 produk sekaligus."); return; }
                    setError(""); setSelectedItemIds((current) => [...new Set([...current, product.itemId])]);
                  } else setSelectedItemIds((current) => current.filter((itemId) => itemId !== product.itemId));
                }} />
                <div className="min-w-0">
                <p className="truncate text-sm font-medium">{product.name}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">ID {product.itemId}{product.sku ? ` · SKU ${product.sku}` : ""} · {product.status}</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-3 text-sm">
                {product.price === null ? <p className="text-xs text-muted-foreground">Harga perlu dibaca dari varian</p> : <p className="font-semibold">{formatPrice.format(product.price)}</p>}
                <div className="text-right">{product.stock === null ? <p className="text-xs text-muted-foreground">Stok perlu dibaca dari varian</p> : <p className="text-xs text-muted-foreground">Stok {product.stock}</p>}
                  <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setEditingProduct(product)}><Pencil className="mr-1.5 h-3.5 w-3.5"/>Edit produk</Button>
                </div>
              </div>
            </li>
          ))}
        </ul>}
        {hasNextPage && <Button type="button" variant="ghost" size="sm" onClick={() => void loadPage(nextOffset, true)} disabled={loading} className="mt-2">Muat halaman berikutnya</Button>}
      </>}
      <ShopeeProductEditor open={Boolean(editingProduct)} onOpenChange={(open) => { if (!open) setEditingProduct(null); }} product={editingProduct} shopId={shopId} environment={environment} onSaved={() => void loadPage(0, false)} />
      <ShopeeBulkProductEditor open={bulkOpen} onOpenChange={setBulkOpen} products={selectedProducts} shopId={shopId} environment={environment} onSaved={() => { setSelectedItemIds([]); void loadPage(0, false); }} />
    </div>
  );
}
