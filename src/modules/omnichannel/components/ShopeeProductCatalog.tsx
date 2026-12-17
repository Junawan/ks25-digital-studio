"use client";

import { useState } from "react";
import { LoaderCircle, PackageSearch, RefreshCw } from "lucide-react";
import { useAuth } from "@/core/providers/AuthProvider";
import { Button } from "@/components/ui/button";

interface ShopeeProduct {
  itemId: string;
  name: string;
  sku: string;
  status: string;
  price: number;
  stock: number;
  imageUrl: string;
  updatedAt: string | null;
}

interface CatalogResponse {
  products: ShopeeProduct[];
  totalCount: number;
  listedCount: number;
  detailCount: number;
  status: "NORMAL" | "UNLIST";
  hasNextPage: boolean;
  nextOffset: number;
}

const formatPrice = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });

export default function ShopeeProductCatalog({ shopId }: { shopId: string }) {
  const { user } = useAuth();
  const [products, setProducts] = useState<ShopeeProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [status, setStatus] = useState<"NORMAL" | "UNLIST">("NORMAL");
  const [listedCount, setListedCount] = useState(0);
  const [detailCount, setDetailCount] = useState(0);

  async function loadPage(offset: number, append: boolean) {
    if (!user || loading) return;
    setLoading(true);
    setError("");
    try {
      const idToken = await user.getIdToken();
      const response = await fetch("/api/omnichannel/shopee/products", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ shopId, offset, status }),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null) as (CatalogResponse & { error?: string; requestId?: string }) | null;
      if (!response.ok || !payload || !Array.isArray(payload.products)) {
        const message = payload?.error === "shopee_api_error"
          ? `Shopee menolak permintaan katalog${payload.requestId ? ` (ID ${payload.requestId})` : ""}.`
          : payload?.error === "shopee_refresh_failed"
            ? "Token Shopee perlu diotorisasi ulang."
            : "Katalog Shopee gagal dimuat.";
        throw new Error(message);
      }
      setProducts((current) => append ? [...current, ...payload.products] : payload.products);
      setTotalCount(payload.totalCount);
      setListedCount(payload.listedCount);
      setDetailCount(payload.detailCount);
      setHasNextPage(payload.hasNextPage);
      setNextOffset(payload.nextOffset);
      setLoaded(true);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Katalog Shopee gagal dimuat.");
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
            <select className="ml-2 h-9 rounded-lg border bg-background px-2 text-sm text-foreground" value={status} onChange={(event) => setStatus(event.target.value as "NORMAL" | "UNLIST")}>
              <option value="NORMAL">Aktif</option>
              <option value="UNLIST">Tidak tayang</option>
            </select>
          </label>
          <Button type="button" variant="outline" size="sm" onClick={() => void loadPage(0, false)} disabled={loading || !user}>
          {loading ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : loaded ? <RefreshCw className="mr-2 h-4 w-4" /> : <PackageSearch className="mr-2 h-4 w-4" />}
          {loaded ? "Muat ulang katalog" : "Muat katalog produk"}
          </Button>
        </div>
      </div>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {loaded && <>
        <p className="mt-3 text-sm font-medium">{totalCount} produk {status === "NORMAL" ? "aktif" : "tidak tayang"} di toko</p>
        {!products.length && listedCount > 0 && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-3 text-sm text-amber-900">Shopee mengembalikan {listedCount} ID produk, tetapi detail hanya tersedia untuk {detailCount}. Coba muat ulang; bila tetap sama, koneksi API sandbox perlu diperiksa.</p>}
        {!products.length && listedCount === 0 && <p className="mt-2 rounded-lg bg-white px-3 py-3 text-sm text-muted-foreground">Tidak ada produk dengan status ini. Coba status “Tidak tayang” atau pastikan produk sudah disimpan di Seller Centre sandbox.</p>}
        {products.length > 0 && <ul className="mt-2 divide-y rounded-xl border bg-white">
          {products.map((product) => (
            <li key={product.itemId} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{product.name}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">ID {product.itemId}{product.sku ? ` · SKU ${product.sku}` : ""} · {product.status}</p>
              </div>
              <div className="shrink-0 text-right text-sm">
                <p className="font-semibold">{formatPrice.format(product.price)}</p>
                <p className="text-xs text-muted-foreground">Stok {product.stock}</p>
              </div>
            </li>
          ))}
        </ul>}
        {hasNextPage && <Button type="button" variant="ghost" size="sm" onClick={() => void loadPage(nextOffset, true)} disabled={loading} className="mt-2">Muat halaman berikutnya</Button>}
      </>}
    </div>
  );
}
