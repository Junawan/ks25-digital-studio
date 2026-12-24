"use client";

import { useState, type FormEvent } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/core/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/shared/components/ui/dialog";
import type { ShopeeEnvironment } from "../shopee/config";

interface CatalogProduct { itemId: string; name: string }
interface ProductModel {
  modelId: string;
  price: number | null;
  stock: number | null;
  locations: Array<{ locationId: string; stock: number }>;
}
interface ProductDetailPayload {
  products?: Array<{ status?: string }>;
  models?: ProductModel[];
  error?: string;
  shopeeError?: string;
  shopeeMessage?: string;
  requestId?: string;
}

function responseError(payload: ProductDetailPayload | null) {
  if (payload?.error === "shopee_api_error") return `${payload.shopeeError ?? "Shopee API error"}${payload.shopeeMessage ? `: ${payload.shopeeMessage}` : ""}`;
  if (payload?.error === "shopee_refresh_failed") return "otorisasi toko perlu diperbarui";
  return payload?.error ?? "permintaan gagal";
}

export default function ShopeeBulkProductEditor({ open, onOpenChange, products, shopId, environment, onSaved }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: CatalogProduct[];
  shopId: string;
  environment: ShopeeEnvironment;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const [saving, setSaving] = useState(false);
  const [itemStatus, setItemStatus] = useState("");
  const [pricePercent, setPricePercent] = useState("");
  const [stockDelta, setStockDelta] = useState("");
  const [progress, setProgress] = useState("");

  async function authorizedFetch(url: string, body: Record<string, unknown>) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user!.getIdToken()}` },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const payload = await response.json().catch(() => null) as ProductDetailPayload & { result?: { failure_list?: Array<{ failed_reason?: string }> } } | null;
    if (!response.ok || !payload) throw new Error(responseError(payload));
    const failures = payload.result?.failure_list ?? [];
    if (failures.length) throw new Error(failures.map((failure) => failure.failed_reason ?? "Shopee menolak perubahan").join("; "));
    return payload;
  }

  async function updateOne(product: CatalogProduct) {
    const detail = await authorizedFetch("/api/omnichannel/shopee/products", {
      shopId, environment, itemId: product.itemId, includeModels: true,
    });
    const models = detail.models ?? [];
    if (models.length > 50 && (pricePercent !== "" || stockDelta !== "")) {
      throw new Error("produk memiliki lebih dari 50 varian; ubah harganya per produk di editor agar sesuai batas API Shopee");
    }
    const actions: Array<{ action: string; extra: Record<string, unknown> }> = [];
    if (itemStatus) actions.push({ action: "update_basic", extra: { itemStatus } });
    if (pricePercent !== "") {
      const percent = Number(pricePercent);
      if (!models.length || models.some((model) => model.price === null || !Number.isFinite(model.price))) {
        throw new Error("harga varian tidak tersedia untuk semua model");
      }
      actions.push({ action: "update_price", extra: { priceList: models.map((model) => ({
        modelId: model.modelId,
        price: Math.max(1, Math.round(Number(model.price) * (1 + percent / 100))),
      })) } });
    }
    if (stockDelta !== "") {
      const delta = Number(stockDelta);
      if (!models.length) throw new Error("varian produk tidak tersedia");
      const stockList = models.map((model) => {
        const locations = model.locations?.length ? model.locations : [{ locationId: "", stock: model.stock ?? 0 }];
        if (locations.some((location) => !Number.isSafeInteger(location.stock) || location.stock + delta < 0)) {
          throw new Error("pengurangan stok akan menghasilkan stok di bawah 0");
        }
        return { modelId: model.modelId, sellerStock: locations.map((location) => ({ locationId: location.locationId, stock: location.stock + delta })) };
      });
      actions.push({ action: "update_stock", extra: { stockList } });
    }
    for (const action of actions) {
      await authorizedFetch("/api/omnichannel/shopee/products/manage", {
        action: action.action, itemId: product.itemId, shopId, environment, ...action.extra,
      });
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !products.length) return;
    const percent = pricePercent === "" ? null : Number(pricePercent);
    const delta = stockDelta === "" ? null : Number(stockDelta);
    if (!itemStatus && percent === null && delta === null) { toast.error("Pilih setidaknya satu perubahan."); return; }
    if (percent !== null && (!Number.isFinite(percent) || percent <= -100 || percent > 1000)) { toast.error("Persentase harga harus lebih dari -100% dan maksimal 1000%."); return; }
    if (delta !== null && !Number.isSafeInteger(delta)) { toast.error("Perubahan stok harus berupa bilangan bulat."); return; }

    setSaving(true);
    const failures: string[] = [];
    let succeeded = 0;
    try {
      for (let index = 0; index < products.length; index += 1) {
        const product = products[index];
        setProgress(`Memperbarui ${index + 1} dari ${products.length}: ${product.name}`);
        try { await updateOne(product); succeeded += 1; }
        catch (error) { failures.push(`${product.name}: ${error instanceof Error ? error.message : "gagal"}`); }
      }
      if (succeeded > 0) onSaved();
      if (failures.length) {
        toast.error(`${succeeded} produk berhasil, ${failures.length} gagal.`, { description: failures.slice(0, 3).join(" | ") });
      } else toast.success(`${succeeded} produk berhasil diperbarui.`);
      onOpenChange(false);
    } finally {
      setSaving(false);
      setProgress("");
    }
  }

  return <Dialog open={open} onOpenChange={(nextOpen) => { if (!saving) onOpenChange(nextOpen); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>Edit massal produk Shopee</DialogTitle>
        <DialogDescription>{products.length} produk dipilih. Kolom yang dibiarkan kosong tidak akan diubah. Toko: {shopId} · {environment === "live" ? "Live" : "Sandbox"}.</DialogDescription>
      </DialogHeader>
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <label className="block space-y-1 text-sm font-medium">Status produk
          <select value={itemStatus} onChange={(event) => setItemStatus(event.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
            <option value="">Jangan ubah status</option>
            <option value="NORMAL">Aktif</option>
            <option value="UNLIST">Tidak ditayangkan</option>
          </select>
        </label>
        <label className="block space-y-1 text-sm font-medium">Ubah harga semua varian (%)
          <input type="number" min="-99.9" max="1000" step="0.1" value={pricePercent} onChange={(event) => setPricePercent(event.target.value)} placeholder="Kosongkan jika tidak diubah" className="h-10 w-full rounded-md border bg-background px-3 text-sm" />
          <span className="block text-xs font-normal text-muted-foreground">Contoh 10 menaikkan tiap harga 10%; -5 menurunkan 5%. Perbandingan harga antarvarian tetap dijaga.</span>
        </label>
        <label className="block space-y-1 text-sm font-medium">Tambah/kurangi stok per lokasi
          <input type="number" step="1" value={stockDelta} onChange={(event) => setStockDelta(event.target.value)} placeholder="Kosongkan jika tidak diubah" className="h-10 w-full rounded-md border bg-background px-3 text-sm" />
          <span className="block text-xs font-normal text-muted-foreground">Gunakan angka positif untuk menambah, negatif untuk mengurangi. Setiap lokasi stok dihitung terpisah.</span>
        </label>
        <div className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">Mass update berlaku untuk produk yang dipilih pada toko dan mode ini saja. Nama/deskripsi, gambar, varian, dan atribut produk tetap perlu diedit per produk. Shopee memproses tiap produk satu per satu; jika salah satu kolom gagal setelah kolom lain berhasil, perubahan yang sudah diterima Shopee tidak dibatalkan otomatis.</div>
        {progress && <p className="text-xs text-muted-foreground">{progress}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>Batal</Button>
          <Button type="submit" disabled={saving || products.length === 0}>{saving && <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />}{saving ? "Memperbarui…" : `Terapkan ke ${products.length} produk`}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
