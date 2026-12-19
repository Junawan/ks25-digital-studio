"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ImagePlus, LoaderCircle, Save, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/core/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/shared/components/ui/dialog";
import type { ShopeeEnvironment } from "../shopee/config";

interface CatalogProduct { itemId: string; name: string; status: string }
interface ProductModel {
  modelId: string;
  name: string;
  sku: string;
  price: number | null;
  stock: number | null;
  locations: Array<{ locationId: string; stock: number }>;
}

function errorMessage(payload: { error?: string; shopeeError?: string; shopeeMessage?: string; requestId?: string } | null) {
  if (payload?.error === "shopee_api_error") return `Shopee menolak perubahan${payload.shopeeError ? ` (${payload.shopeeError})` : ""}${payload.shopeeMessage ? `: ${payload.shopeeMessage}` : ""}${payload.requestId ? ` · ID ${payload.requestId}` : ""}`;
  if (payload?.error === "shopee_refresh_failed") return "Otorisasi toko perlu diperbarui. Hubungkan kembali toko Shopee Live.";
  if (payload?.error === "shop_not_connected") return "Toko ini tidak terhubung pada mode yang dipilih.";
  if (payload?.error === "invalid_stock_list") return "Format stok tidak valid. Periksa jumlah dan lokasi stok.";
  if (payload?.error === "invalid_price_list") return "Harga harus lebih dari nol dan jumlah varian yang diubah maksimal 50.";
  return "Perubahan produk gagal disimpan.";
}

export default function ShopeeProductEditor({ open, onOpenChange, product, shopId, environment, onSaved }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: CatalogProduct | null;
  shopId: string;
  environment: ShopeeEnvironment;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [error, setError] = useState("");
  const [itemName, setItemName] = useState("");
  const [description, setDescription] = useState("");
  const [itemStatus, setItemStatus] = useState("NORMAL");
  const [models, setModels] = useState<ProductModel[]>([]);
  const [imageIds, setImageIds] = useState<string[]>([]);
  const [imageUrls, setImageUrls] = useState<string[]>([]);

  useEffect(() => {
    if (!open || !product || !user) return;
    let cancelled = false;
    void Promise.resolve().then(async () => {
      if (cancelled) return;
      setLoading(true);
      setError("");
      try {
        const response = await fetch("/api/omnichannel/shopee/products", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
          body: JSON.stringify({ shopId, environment, itemId: product.itemId, includeModels: true }),
          cache: "no-store",
        });
        const payload = await response.json().catch(() => null) as { products?: Array<{ name?: string; description?: string; status?: string; imageIds?: string[]; imageUrls?: string[] }>; models?: ProductModel[]; error?: string } | null;
        if (!response.ok || !payload?.products?.[0]) throw new Error(payload?.error ?? "Detail produk gagal dimuat dari Shopee.");
        if (cancelled) return;
        const detail = payload.products[0];
        setItemName(detail.name ?? product.name);
        setDescription(detail.description ?? "");
        setItemStatus(detail.status === "UNLIST" || detail.status === "NORMAL" ? detail.status : "UNCHANGED");
        setImageIds(detail.imageIds ?? []);
        setImageUrls(detail.imageUrls ?? []);
        setModels(Array.isArray(payload.models) ? payload.models.map((model) => ({ ...model,
          locations: model.locations?.length ? model.locations : [{ locationId: "", stock: model.stock ?? 0 }],
        })) : []);
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Detail produk gagal dimuat.");
      } finally { if (!cancelled) setLoading(false); }
    });
    return () => { cancelled = true; };
  }, [environment, open, product, shopId, user]);

  async function callManage(action: string, extra: Record<string, unknown>) {
    const response = await fetch("/api/omnichannel/shopee/products/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user!.getIdToken()}` },
      body: JSON.stringify({ action, itemId: product!.itemId, shopId, environment, ...extra }),
      cache: "no-store",
    });
    const payload = await response.json().catch(() => null) as { error?: string; shopeeError?: string; shopeeMessage?: string; requestId?: string; result?: { failure_list?: Array<{ failed_reason?: string }> } } | null;
    if (!response.ok) throw new Error(errorMessage(payload));
    const failures = payload?.result?.failure_list ?? [];
    if (failures.length) throw new Error(`Shopee menolak ${failures.length} perubahan: ${failures.map((failure) => failure.failed_reason ?? "alasan tidak tersedia").join(", ")}`);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !product || !itemName.trim() || models.length === 0) return;
    if (models.some((model) => model.price === null || !Number.isFinite(Number(model.price)) || Number(model.price) <= 0
      || !model.locations.length || model.locations.some((location) => !Number.isSafeInteger(Number(location.stock)) || Number(location.stock) < 0))) {
      setError("Pastikan harga dan stok setiap varian sudah valid.");
      return;
    }
    setSaving(true);
    setError("");
    const completed: string[] = [];
    try {
      await callManage("update_basic", { itemName: itemName.trim(), description, ...(itemStatus !== "UNCHANGED" ? { itemStatus } : {}), ...(imageIds.length ? { imageIds } : {}) });
      completed.push("Informasi produk");
      await callManage("update_price", { priceList: models.map((model) => ({ modelId: model.modelId, price: model.price })) });
      completed.push("Harga");
      await callManage("update_stock", { stockList: models.map((model) => ({ modelId: model.modelId,
        sellerStock: model.locations.map((location) => ({ locationId: location.locationId, stock: location.stock })) })) });
      completed.push("Stok");
      toast.success("Informasi produk, harga, dan stok berhasil dikirim ke Shopee.");
      onSaved();
      onOpenChange(false);
    } catch (saveError) {
      const detail = saveError instanceof Error ? saveError.message : "Perubahan produk gagal disimpan.";
      setError(completed.length ? `${completed.join(", ")} sudah dikirim. Bagian berikutnya gagal: ${detail}. Segarkan katalog sebelum mencoba lagi.` : detail);
    } finally { setSaving(false); }
  }

  function patchModel(modelId: string, patch: Partial<ProductModel>) {
    setModels((current) => current.map((model) => model.modelId === modelId ? { ...model, ...patch } : model));
  }
  function patchLocation(modelId: string, index: number, stock: number) {
    setModels((current) => current.map((model) => model.modelId === modelId ? { ...model,
      locations: model.locations.map((location, locationIndex) => locationIndex === index ? { ...location, stock } : location) } : model));
  }

  async function uploadImages(files: FileList | null) {
    if (!files?.length || !user) return;
    const selected = Array.from(files).slice(0, Math.max(0, 9 - imageIds.length));
    if (!selected.length) { setError("Maksimal 9 gambar untuk satu produk."); return; }
    setUploadingImages(true);
    setError("");
    try {
      const nextIds = [...imageIds];
      const nextUrls = [...imageUrls];
      for (const file of selected) {
        const form = new FormData();
        form.append("image", file);
        form.append("shopId", shopId);
        form.append("environment", environment);
        const response = await fetch("/api/omnichannel/shopee/products/media", {
          method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}` }, body: form, cache: "no-store",
        });
        const payload = await response.json().catch(() => null) as { imageId?: string; imageUrl?: string; error?: string; shopeeError?: string; shopeeMessage?: string; requestId?: string } | null;
        if (!response.ok || !payload?.imageId) throw new Error(payload?.shopeeMessage ?? payload?.shopeeError ?? payload?.error ?? "Gambar gagal diunggah ke Shopee.");
        nextIds.push(payload.imageId);
        nextUrls.push(payload.imageUrl ?? "");
      }
      setImageIds(nextIds);
      setImageUrls(nextUrls);
      toast.success(`${selected.length} gambar berhasil diunggah ke Shopee.`);
    } catch (uploadError) { setError(uploadError instanceof Error ? uploadError.message : "Gambar gagal diunggah."); }
    finally { setUploadingImages(false); }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>Edit produk Shopee</DialogTitle><DialogDescription>Toko {shopId} · {environment === "live" ? "Live" : "Sandbox"} · ID produk {product?.itemId}</DialogDescription></DialogHeader>
      {loading ? <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin"/>Memuat detail dan varian dari Shopee…</p> : <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <label className="block space-y-1.5 text-sm font-medium">Judul produk<input className="h-10 w-full rounded-md border bg-background px-3" value={itemName} onChange={(event) => setItemName(event.target.value)} maxLength={120} required /></label>
        <label className="block space-y-1.5 text-sm font-medium">Deskripsi<textarea className="min-h-28 w-full rounded-md border bg-background px-3 py-2 font-normal" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={5000} /></label>
        <label className="block space-y-1.5 text-sm font-medium">Status<select className="h-10 w-full rounded-md border bg-background px-3" value={itemStatus} onChange={(event) => setItemStatus(event.target.value)}><option value="NORMAL">Aktif</option><option value="UNLIST">Tidak ditayangkan</option>{itemStatus === "UNCHANGED" && <option value="UNCHANGED">Pertahankan status Shopee</option>}</select></label>
        <section className="space-y-3 rounded-xl border p-4"><div className="flex items-center justify-between gap-3"><div><h3 className="font-semibold">Foto produk</h3><p className="text-xs text-muted-foreground">Unggah JPG, PNG, atau WebP ke Shopee. Maksimal 9 gambar, 10 MB per gambar.</p></div><label className="inline-flex h-9 cursor-pointer items-center rounded-md border px-3 text-sm font-medium">{uploadingImages ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <ImagePlus className="mr-2 h-4 w-4"/>}Tambah foto<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploadingImages || imageIds.length >= 9} onChange={(event) => { void uploadImages(event.target.files); event.currentTarget.value = ""; }} /></label></div>
          <div className="flex flex-wrap gap-2">{imageIds.map((imageId, index) => <div key={`${imageId}-${index}`} className="relative h-20 w-20 overflow-hidden rounded-lg border bg-muted" title={`Gambar ${index + 1}`}>
            {imageUrls[index] && <div className="h-full w-full bg-cover bg-center" style={{ backgroundImage: `url(${JSON.stringify(imageUrls[index])})` }} />}
            <span className="absolute bottom-0 left-0 right-0 bg-black/60 px-1 text-center text-[10px] text-white">{index === 0 ? "Utama" : `Foto ${index + 1}`}</span>
            <button type="button" aria-label={`Hapus foto ${index + 1}`} disabled={imageIds.length <= 1} className="absolute right-0 top-0 rounded-bl bg-white/90 p-1 disabled:opacity-40" onClick={() => { setImageIds((current) => current.filter((_, currentIndex) => currentIndex !== index)); setImageUrls((current) => current.filter((_, currentIndex) => currentIndex !== index)); }}><X className="h-3 w-3"/></button>
          </div>)}</div>
        </section>
        <section className="space-y-3 rounded-xl border p-4"><div><h3 className="font-semibold">Harga dan stok per varian</h3><p className="text-xs text-muted-foreground">Harga yang diubah adalah harga normal. Harga promosi dikelola terpisah pada menu promosi.</p></div>
          {models.map((model) => <div key={model.modelId} className="space-y-2 rounded-lg bg-muted/40 p-3"><p className="text-sm font-medium">{model.name}{model.sku ? ` · SKU ${model.sku}` : ""}</p>
            <label className="block space-y-1 text-xs font-medium">Harga normal (Rp)<input type="number" min="1" step="1" className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={model.price ?? ""} onChange={(event) => patchModel(model.modelId, { price: Number(event.target.value) })} required /></label>
            {model.locations.map((location, index) => <label key={`${model.modelId}-${location.locationId}-${index}`} className="block space-y-1 text-xs font-medium">Stok penjual{location.locationId ? ` · lokasi ${location.locationId}` : ""}<input type="number" min="0" step="1" className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={location.stock} onChange={(event) => patchLocation(model.modelId, index, Number(event.target.value))} required /></label>)}
          </div>)}
        </section>
        <p className="text-xs text-muted-foreground">Pembaruan dikirim melalui API Shopee dan dapat ditolak bila produk sedang dipromosikan, stok tertahan, atau izin aplikasi tidak mencakup pengelolaan produk.</p>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Batal</Button><Button type="submit" disabled={saving || loading || !models.length}>{saving ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <Save className="mr-2 h-4 w-4"/>}Simpan ke Shopee</Button></DialogFooter>
      </form>}
    </DialogContent>
  </Dialog>;
}
