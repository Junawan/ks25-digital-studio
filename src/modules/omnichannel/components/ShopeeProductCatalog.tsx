"use client";

import { useState } from "react";
import { LoaderCircle, PackageSearch, RefreshCw } from "lucide-react";
import { useAuth } from "@/core/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import type { ShopeeEnvironment } from "../shopee/config";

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
  const [manualItemId, setManualItemId] = useState("");
  const [listedCount, setListedCount] = useState(0);
  const [detailCount, setDetailCount] = useState(0);
  const [diagnostics, setDiagnostics] = useState<CatalogResponse["diagnostics"]>({ itemArrayKey: "none", responseTotalCount: null });
  const visibleProducts = products.filter((product) => status === "ALL" || product.status === status);

  async function loadPage(offset: number, append: boolean) {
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
  }

  async function loadProductById() {
    if (!user || loading) return;
    const itemId = manualItemId.trim();
    if (!/^\d+$/.test(itemId)) {
      setError("Masukkan ID produk Shopee berupa angka.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const idToken = await user.getIdToken();
      const response = await fetch("/api/omnichannel/shopee/products", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ shopId, itemId, environment }),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null) as (CatalogResponse & { error?: string; shopeeError?: string; shopeeMessage?: string; requestId?: string }) | null;
      if (!response.ok || !payload || !Array.isArray(payload.products)) {
        const reason = payload?.error === "shopee_api_error"
          ? `Shopee menolak pembacaan produk${payload.shopeeError ? `: ${payload.shopeeError}` : ""}${payload.shopeeMessage ? ` — ${payload.shopeeMessage}` : ""}${payload.requestId ? ` (ID ${payload.requestId})` : ""}.`
          : "Produk gagal dibaca dari Shopee.";
        throw new Error(reason);
      }
      if (!payload.products.length) throw new Error("ID produk tidak ditemukan pada toko Shopee ini.");
      const byId = new Map(products.map((product) => [product.itemId, product]));
      payload.products.forEach((product) => byId.set(product.itemId, product));
      const mergedProducts = [...byId.values()];
      setProducts(mergedProducts);
      setTotalCount(mergedProducts.length);
      setListedCount(mergedProducts.length);
      setDetailCount(mergedProducts.length);
      setDiagnostics(payload.diagnostics);
      setStatus("ALL");
      setHasNextPage(false);
      setLoaded(true);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Produk gagal dibaca dari Shopee.");
    } finally {
      setLoading(false);
    }
  }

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
      <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg bg-muted/30 p-3">
        <label className="min-w-56 flex-1 text-xs text-muted-foreground">Baca produk langsung dari ID Shopee
          <input className="mt-1 h-9 w-full rounded-lg border bg-background px-3 text-sm text-foreground" inputMode="numeric" pattern="[0-9]*" value={manualItemId} onChange={(event) => setManualItemId(event.target.value)} placeholder="Contoh: 846083616" />
        </label>
        <Button type="button" variant="outline" size="sm" onClick={() => void loadProductById()} disabled={loading || !user}>
          {loading ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <PackageSearch className="mr-2 h-4 w-4" />}
          Baca produk
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Jalur ini hanya membaca satu listing berdasarkan ID dan tidak mengubah toko.</p>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {loaded && <>
        <p className="mt-3 text-sm font-medium">{totalCount} produk ditemukan di toko</p>
        {!products.length && listedCount > 0 && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-3 text-sm text-amber-900">Shopee mengembalikan {listedCount} ID produk, tetapi detail hanya tersedia untuk {detailCount}. Muat ulang katalog atau periksa koneksi {environment === "live" ? "Live" : "sandbox"}.</p>}
        {!products.length && listedCount === 0 && <div className="mt-2 rounded-lg bg-white px-3 py-3 text-sm text-muted-foreground"><p>API Shopee tidak mengembalikan produk untuk pilihan ini. Pastikan toko ini adalah toko yang diotorisasi pada lingkungan {environment === "live" ? "Live" : "sandbox"}.</p><p className="mt-2 text-xs">Diagnostik respons: daftar {diagnostics.itemArrayKey}; total dari API {diagnostics.responseTotalCount ?? "tidak dikirim"}; status diminta {status}; Shop ID {shopId}.</p></div>}
        {products.length > 0 && !visibleProducts.length && <p className="mt-2 rounded-lg bg-white px-3 py-3 text-sm text-muted-foreground">Tidak ada produk dengan status ini pada hasil katalog.</p>}
        {visibleProducts.length > 0 && <ul className="mt-2 divide-y rounded-xl border bg-white">
          {visibleProducts.map((product) => (
            <li key={product.itemId} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{product.name}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">ID {product.itemId}{product.sku ? ` · SKU ${product.sku}` : ""} · {product.status}</p>
              </div>
              <div className="shrink-0 text-right text-sm">
                {product.price === null ? <p className="text-xs text-muted-foreground">Harga perlu dibaca dari varian</p> : <p className="font-semibold">{formatPrice.format(product.price)}</p>}
                {product.stock === null ? <p className="text-xs text-muted-foreground">Stok perlu dibaca dari varian</p> : <p className="text-xs text-muted-foreground">Stok {product.stock}</p>}
              </div>
            </li>
          ))}
        </ul>}
        {hasNextPage && <Button type="button" variant="ghost" size="sm" onClick={() => void loadPage(nextOffset, true)} disabled={loading} className="mt-2">Muat halaman berikutnya</Button>}
      </>}
    </div>
  );
}
