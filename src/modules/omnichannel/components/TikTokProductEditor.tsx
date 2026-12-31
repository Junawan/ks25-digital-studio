"use client";

import { useEffect, useState, type FormEvent } from "react";
import { LoaderCircle, Save } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/core/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/shared/components/ui/dialog";

interface TikTokSku {
  id: string;
  sellerSku: string;
  price: unknown;
  stock: number | null;
  inventory: Array<{ warehouseId: string; quantity: number }>;
}
interface TikTokProduct { productId: string; title: string; skus: TikTokSku[] }

function inventoryKey(skuId: string, warehouseId: string) { return `${skuId}:${warehouseId}`; }
function priceNumber(value: unknown) {
  const amount = value && typeof value === "object" ? (value as Record<string, unknown>).amount : value;
  if (amount === null || amount === undefined || amount === "") return null;
  const parsed = Number(amount);
  return Number.isFinite(parsed) ? parsed : null;
}
function initialPrices(product: TikTokProduct | null) {
  return Object.fromEntries((product?.skus ?? []).map((sku) => {
    const amount = priceNumber(sku.price);
    return [sku.id, amount === null ? "" : String(amount)];
  }));
}
function initialStock(product: TikTokProduct | null) {
  return Object.fromEntries((product?.skus ?? []).flatMap((sku) => sku.inventory.map((row) => [inventoryKey(sku.id, row.warehouseId), String(row.quantity)])));
}

export default function TikTokProductEditor({ open, onOpenChange, product, shopId, onSaved }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: TikTokProduct | null;
  shopId: string;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const [prices, setPrices] = useState<Record<string, string>>(() => initialPrices(product));
  const [originalPrices, setOriginalPrices] = useState<Record<string, number | null>>(() => Object.fromEntries((product?.skus ?? []).map((sku) => [sku.id, priceNumber(sku.price)])));
  const [stock, setStock] = useState<Record<string, string>>(() => initialStock(product));
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [saving, setSaving] = useState(false);
  const originalStock = Object.fromEntries((product?.skus ?? []).flatMap((sku) => sku.inventory.map((row) => [inventoryKey(sku.id, row.warehouseId), row.quantity])));

  useEffect(() => {
    if (!open || !user || !product) return;
    let cancelled = false;
    setLoadingDetails(true);
    void (async () => {
      try {
        const response = await fetch("/api/omnichannel/tiktok/products/detail", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
          body: JSON.stringify({ shopId, productId: product.productId }),
          cache: "no-store",
        });
        const payload = await response.json().catch(() => null) as { skus?: Array<{ id?: string; price?: unknown }>; providerCode?: string; requestId?: string } | null;
        if (!response.ok || !Array.isArray(payload?.skus)) throw new Error(`Detail harga produk gagal dimuat${payload?.providerCode ? ` · ${payload.providerCode}` : ""}${payload?.requestId ? ` · ID ${payload.requestId}` : ""}.`);
        if (cancelled) return;
        const values = Object.fromEntries(payload.skus.flatMap((sku) => {
          if (typeof sku.id !== "string") return [];
          return [[sku.id, priceNumber(sku.price)]];
        }));
        setOriginalPrices(values);
        setPrices(Object.fromEntries(Object.entries(values).map(([id, amount]) => [id, amount === null ? "" : String(amount)])));
      } catch (error) {
        if (!cancelled) {
          setOriginalPrices(Object.fromEntries((product.skus ?? []).map((sku) => [sku.id, null])));
          setPrices(Object.fromEntries((product.skus ?? []).map((sku) => [sku.id, ""])));
          toast.error(error instanceof Error ? error.message : "Detail harga TikTok gagal dimuat.");
        }
      } finally {
        if (!cancelled) setLoadingDetails(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, product, shopId, user]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !product) return;
    const priceUpdates = product.skus.flatMap((sku) => {
      const amount = Number(prices[sku.id]);
      return prices[sku.id] !== undefined && prices[sku.id].trim() !== "" && Number.isFinite(amount) && amount > 0 && amount !== originalPrices[sku.id]
        ? [{ skuId: sku.id, amount }] : [];
    });
    const inventoryUpdates = product.skus.flatMap((sku) => sku.inventory.flatMap((row) => {
      const key = inventoryKey(sku.id, row.warehouseId);
      const quantity = Number(stock[key]);
      return stock[key] !== undefined && Number.isSafeInteger(quantity) && quantity >= 0 && quantity !== originalStock[key]
        ? [{ skuId: sku.id, warehouseId: row.warehouseId, quantity }] : [];
    }));
    if (!priceUpdates.length && !inventoryUpdates.length) { toast.info("Belum ada perubahan harga atau stok."); return; }
    setSaving(true);
    try {
      const response = await fetch("/api/omnichannel/tiktok/products/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ shopId, productId: product.productId, prices: priceUpdates, inventory: inventoryUpdates }),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null) as { error?: string; providerCode?: string; providerMessage?: string; requestId?: string; partialApplied?: boolean } | null;
      if (!response.ok) {
        const detail = payload?.providerCode === "105005"
          ? "Izin Product Modify (seller.product.write) belum aktif pada aplikasi atau belum disetujui saat toko diotorisasi. Aktifkan/ajukan izin itu di Partner Center, lalu minta toko mengotorisasi ulang."
          : payload?.providerMessage || "Periksa izin aplikasi dan status produk di kanal TikTok.";
        const partial = payload?.partialApplied ? " Harga mungkin sudah tersimpan sebelum pembaruan stok gagal; muat ulang katalog untuk memastikan." : "";
        throw new Error(`${detail}${partial}${payload?.requestId ? ` · ID permintaan ${payload.requestId}` : ""}`);
      }
      toast.success("Harga dan stok kanal TikTok berhasil diperbarui.");
      onSaved();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Perubahan produk gagal.");
    } finally { setSaving(false); }
  }

  return <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Kelola produk kanal TikTok</DialogTitle>
        <DialogDescription>{product?.title} · ID {product?.productId}. Perubahan akan dikirim ke toko yang dipilih.</DialogDescription>
      </DialogHeader>
      <form onSubmit={(event) => void submit(event)} className="space-y-3">
        {loadingDetails && <p className="rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">Mengambil harga terbaru dari kanal TikTok…</p>}
        {!product?.skus.length && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Kanal TikTok tidak mengembalikan SKU yang dapat diedit untuk produk ini.</p>}
        {product?.skus.map((sku, index) => <section key={sku.id} className="space-y-2 rounded-xl border p-3">
          <p className="text-sm font-semibold">{sku.sellerSku || `SKU ${index + 1}`} · {sku.id}</p>
          <label className="block space-y-1 text-xs font-medium">Harga (IDR)
            <input type="number" min="1" step="1" required disabled={loadingDetails} placeholder={loadingDetails ? "Memuat…" : "Harga belum tersedia"} value={prices[sku.id] ?? ""} onChange={(event) => setPrices((current) => ({ ...current, [sku.id]: event.target.value }))} className="h-9 w-full rounded-md border bg-background px-3 text-sm" />
          </label>
          {sku.inventory.length ? sku.inventory.map((row) => {
            const key = inventoryKey(sku.id, row.warehouseId);
            return <label key={key} className="block space-y-1 text-xs font-medium">Stok tersedia · Gudang {row.warehouseId}
              <input type="number" min="0" step="1" required value={stock[key] ?? ""} onChange={(event) => setStock((current) => ({ ...current, [key]: event.target.value }))} className="h-9 w-full rounded-md border bg-background px-3 text-sm" />
            </label>;
          }) : <p className="text-xs text-muted-foreground">Data lokasi gudang tidak tersedia; stok produk ini tidak dapat diubah dari modul.</p>}
        </section>)}
        <p className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">Harga dan stok hanya dapat disimpan jika aplikasi memiliki cakupan Product Modify dan produk memenuhi aturan kanal TikTok. Stok diperbarui per gudang; promo aktif, pesanan terkunci, atau gudang yang tidak tersedia dapat membuat TikTok menolak perubahan.</p>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>Tutup</Button>
          <Button type="submit" disabled={saving || loadingDetails || !product?.skus.length}>{saving ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}{saving ? "Menyimpan…" : "Simpan perubahan"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
