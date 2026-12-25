"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ExternalLink, LoaderCircle, Percent, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/core/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import type { ShopeeEnvironment } from "../shopee/config";

type Discount = { discount_id: number | string; discount_name: string; status?: string; start_time?: number; end_time?: number };
type FlashSale = { flash_sale_id: number | string; status?: number; type?: number; start_time?: number; end_time?: number; item_count?: number; enabled_item_count?: number };
type ApiPayload = { error?: string; shopeeError?: string; shopeeMessage?: string; requestId?: string; result?: { discount_list?: Discount[]; flash_sale_list?: FlashSale[]; more?: boolean; total_count?: number; discount_id?: number | string; error_list?: Array<{ failed_reason?: string }> } };
const sellerCenterPromotions = [
  ["Iklan Shopee", "Penjualan & jangkauan"], ["Affiliate Marketing Solution", "Penjualan & jangkauan"], ["Shopee LIVE", "Penjualan & jangkauan"],
  ["Diskon", "Promosi toko"], ["Voucher Toko Saya", "Promosi toko"], ["SPayLater Xtra 0%", "Promosi toko"], ["Flash Sale Toko Saya", "Promosi toko"],
  ["Chat Broadcast", "Promosi toko"], ["Promo Ongkir Toko", "Promosi toko"], ["Iklan Eksternal Shopee", "Penjualan & jangkauan"], ["Hadiah Penilaian", "Promosi toko"],
  ["Program Ekspor Shopee", "Program Shopee"], ["Koin Penjual", "Promosi toko"], ["Game Toko", "Promosi toko"], ["Promo Livestream Affiliate", "Penjualan & jangkauan"],
  ["Program Nominasi Pintar", "Event Shopee"], ["Hemat Biaya Layanan Gratis Ongkir XTRA", "Event Shopee"], ["Promo XTRA", "Event Shopee"],
  ["Live XTRA", "Event Shopee"], ["Promo XTRA+", "Event Shopee"], ["Video XTRA", "Event Shopee"],
];
const localDateTime = (date: Date) => { const offset = date.getTimezoneOffset(); return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16); };

export default function ShopeePromotionManager({ shopId, shopName, environment }: { shopId: string; shopName: string; environment: ShopeeEnvironment }) {
  const { user } = useAuth();
  const [discounts, setDiscounts] = useState<Discount[]>([]);
  const [flashSales, setFlashSales] = useState<FlashSale[]>([]);
  const [loading, setLoading] = useState(false);
  const [flashSalesLoading, setFlashSalesLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [startTime, setStartTime] = useState(() => localDateTime(new Date(Date.now() + 2 * 3600_000)));
  const [endTime, setEndTime] = useState(() => localDateTime(new Date(Date.now() + 26 * 3600_000)));
  const [itemId, setItemId] = useState("");
  const [modelId, setModelId] = useState("");
  const [promotionPrice, setPromotionPrice] = useState("");
  const [purchaseLimit, setPurchaseLimit] = useState("0");

  const callApi = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    if (!user) throw new Error("Sesi pengguna belum tersedia.");
    const response = await fetch("/api/omnichannel/shopee/promotions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ action, shopId, environment, ...extra }), cache: "no-store" });
    const payload = await response.json().catch(() => null) as ApiPayload | null;
    if (!response.ok) throw new Error(payload?.shopeeMessage || (payload?.shopeeError ? `Shopee: ${payload.shopeeError}` : payload?.error === "shopee_api_error" ? `Shopee menolak permintaan${payload.requestId ? ` · ID ${payload.requestId}` : ""}` : payload?.error === "shop_not_connected" ? "Toko tidak terhubung pada mode yang dipilih." : "Permintaan promosi gagal."));
    return payload?.result ?? {};
  }, [environment, shopId, user]);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true); setError("");
    try { const result = await callApi("list"); setDiscounts(result.discount_list ?? []); }
    catch (loadError) { setError(loadError instanceof Error ? loadError.message : "Promosi gagal dimuat."); }
    finally { setLoading(false); }
  }, [callApi, user]);
  const loadFlashSales = useCallback(async () => {
    if (!user) return;
    setFlashSalesLoading(true);
    try { const result = await callApi("flash_list", { type: 0, offset: 0, limit: 50 }); setFlashSales(result.flash_sale_list ?? []); }
    catch (loadError) { setError(loadError instanceof Error ? loadError.message : "Flash Sale Shopee gagal dimuat."); }
    finally { setFlashSalesLoading(false); }
  }, [callApi, user]);
  useEffect(() => { void Promise.resolve().then(() => { void load(); void loadFlashSales(); }); }, [load, loadFlashSales]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return;
    const start = Math.floor(new Date(startTime).getTime() / 1000);
    const end = Math.floor(new Date(endTime).getTime() / 1000);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < Math.floor(Date.now() / 1000) + 3600 || end <= start) { setError("Mulai promosi minimal satu jam dari sekarang dan waktu selesai harus sesudah waktu mulai."); return; }
    if (!window.confirm(`Buat promosi “${name.trim()}” di toko ${shopName} (ID ${shopId}, ${environment === "live" ? "Live" : "Sandbox"})? Promosi akan dikirim langsung ke Shopee.`)) return;
    setSaving(true); setError("");
    try {
      const created = await callApi("create", { name: name.trim(), startTime: start, endTime: end });
      const discountId = created.discount_id;
      if (!discountId) throw new Error("Promosi dibuat, tetapi ID tidak diterima. Segarkan daftar sebelum mencoba lagi.");
      if (itemId.trim() && promotionPrice.trim()) {
        try { await callApi("add_item", { discountId: String(discountId), itemId: itemId.trim(), modelId: modelId.trim(), promotionPrice: Number(promotionPrice), purchaseLimit: Number(purchaseLimit) }); }
        catch (itemError) { await load(); throw new Error(`Promosi berhasil dibuat (ID ${discountId}), tetapi produk belum ditambahkan: ${itemError instanceof Error ? itemError.message : "gagal"}`); }
      }
      toast.success(itemId.trim() ? "Promosi dan produk berhasil dikirim ke Shopee." : "Promosi berhasil dibuat. Tambahkan produk melalui kolom produk di form untuk menyertakannya.");
      setName(""); setItemId(""); setModelId(""); setPromotionPrice(""); await load();
    } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Promosi gagal disimpan."); }
    finally { setSaving(false); }
  }

  return <section className="space-y-5 rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><Percent className="h-5 w-5 text-violet-700"/><h2 className="text-lg font-semibold">Promosi Shopee</h2></div><p className="mt-1 text-sm text-muted-foreground">Toko: {shopName} · ID {shopId}. Buat diskon toko dan sertakan satu produk. Waktu mengikuti zona lokal perangkat.</p></div><Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`}/>Segarkan</Button></div>
    <form onSubmit={(event) => void submit(event)} className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2">
      <label className="space-y-1 text-sm font-medium sm:col-span-2">Nama promosi<input className="h-10 w-full rounded-md border bg-background px-3 font-normal" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required /></label>
      <label className="space-y-1 text-sm font-medium">Mulai<input type="datetime-local" className="h-10 w-full rounded-md border bg-background px-3 font-normal" value={startTime} onChange={(event) => setStartTime(event.target.value)} required /></label>
      <label className="space-y-1 text-sm font-medium">Selesai<input type="datetime-local" className="h-10 w-full rounded-md border bg-background px-3 font-normal" value={endTime} onChange={(event) => setEndTime(event.target.value)} required /></label>
      <label className="space-y-1 text-sm font-medium">ID produk Shopee (opsional)<input inputMode="numeric" pattern="[0-9]*" className="h-10 w-full rounded-md border bg-background px-3 font-normal" value={itemId} onChange={(event) => setItemId(event.target.value)} placeholder="Salin dari katalog produk" /></label>
      <label className="space-y-1 text-sm font-medium">ID varian (opsional)<input inputMode="numeric" pattern="[0-9]*" className="h-10 w-full rounded-md border bg-background px-3 font-normal" value={modelId} onChange={(event) => setModelId(event.target.value)} placeholder="Isi jika produk memiliki varian" disabled={!itemId} /></label>
      <label className="space-y-1 text-sm font-medium">Harga promosi (Rp)<input type="number" min="1" step="1" className="h-10 w-full rounded-md border bg-background px-3 font-normal" value={promotionPrice} onChange={(event) => setPromotionPrice(event.target.value)} disabled={!itemId} /></label>
      <label className="space-y-1 text-sm font-medium">Batas pembelian per pesanan<input type="number" min="0" step="1" className="h-10 w-full rounded-md border bg-background px-3 font-normal" value={purchaseLimit} onChange={(event) => setPurchaseLimit(event.target.value)} disabled={!itemId} /><span className="block text-xs font-normal text-muted-foreground">0 berarti tanpa batas khusus.</span></label>
      <div className="flex items-end sm:justify-end"><Button type="submit" disabled={saving || !name.trim() || Boolean(itemId && !promotionPrice)}>{saving ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <Plus className="mr-2 h-4 w-4"/>}Buat promosi</Button></div>
    </form>
    {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    <section className="space-y-3 rounded-xl border p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">Flash Sale Toko dari Shopee</h3><p className="mt-1 text-xs text-muted-foreground">Sesi Flash Sale yang benar-benar terdaftar di toko ini, diambil melalui Shopee Open API.</p></div><Button type="button" variant="outline" size="sm" onClick={() => void loadFlashSales()} disabled={flashSalesLoading}><RefreshCw className={`mr-2 h-4 w-4 ${flashSalesLoading ? "animate-spin" : ""}`}/>Muat Flash Sale</Button></div>
      {flashSalesLoading ? <p className="text-sm text-muted-foreground">Memuat sesi Flash Sale dari Shopee…</p> : flashSales.length ? <div className="space-y-2">{flashSales.map((sale) => <article key={String(sale.flash_sale_id)} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5"><div><p className="font-medium">Flash Sale · ID {sale.flash_sale_id}</p><p className="text-xs text-muted-foreground">{sale.start_time ? new Date(sale.start_time * 1000).toLocaleString("id-ID") : "Jadwal belum tersedia"}{sale.end_time ? ` – ${new Date(sale.end_time * 1000).toLocaleString("id-ID")}` : ""} · {sale.enabled_item_count ?? 0}/{sale.item_count ?? 0} produk aktif</p></div><span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">{sale.type === 1 ? "Akan datang" : sale.type === 2 ? "Berlangsung" : sale.type === 3 ? "Selesai" : sale.status === 2 ? "Nonaktif" : sale.status === 3 ? "Ditolak Shopee" : "Status tidak tersedia"}</span></article>)}</div> : <p className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">Shopee tidak mengembalikan sesi Flash Sale untuk toko pada mode ini.</p>}
    </section>
    <div><h3 className="font-semibold">Daftar promosi</h3>{loading ? <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin"/>Memuat promosi…</p> : discounts.length ? <div className="mt-3 space-y-2">{discounts.map((discount) => <article key={String(discount.discount_id)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"><div><p className="font-medium">{discount.discount_name}</p><p className="text-xs text-muted-foreground">ID {discount.discount_id} · {discount.start_time ? new Date(discount.start_time * 1000).toLocaleString("id-ID") : "—"} – {discount.end_time ? new Date(discount.end_time * 1000).toLocaleString("id-ID") : "—"}</p></div><span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">{discount.status ?? "Status tidak tersedia"}</span></article>)}</div> : <p className="mt-2 text-sm text-muted-foreground">Belum ada promosi yang dikembalikan oleh Shopee.</p>}</div>
    <section className="space-y-4 rounded-xl border p-4"><div><h3 className="font-semibold">Promosi lain di Seller Center</h3><p className="mt-1 text-xs text-muted-foreground">Event Shopee dan menu pemasaran berikut ditautkan ke Seller Center. Daftar ini bukan data kampanye aktif; API aplikasi belum memberikan daftar Event atau pendaftaran kampanye.</p></div>{Array.from(new Set(sellerCenterPromotions.map(([, group]) => group))).map((group) => <div key={group} className="space-y-2"><h4 className="text-sm font-semibold">{group}</h4><div className="grid gap-2 sm:grid-cols-2">{sellerCenterPromotions.filter(([, itemGroup]) => itemGroup === group).map(([title]) => <a key={title} href="https://seller.shopee.co.id/portal/marketing" target="_blank" rel="noreferrer" className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm hover:bg-muted/50"><span><span className="block font-medium">{title}</span><span className="text-xs text-muted-foreground">Buka di Seller Center</span></span><ExternalLink className="h-4 w-4 shrink-0 text-muted-foreground"/></a>)}</div></div>)}</section>
    <p className="text-xs text-muted-foreground">Pembuatan promosi diskon adalah perubahan langsung pada toko yang dipilih. Shopee dapat menolak item atau jadwal berdasarkan harga, stok, status produk, dan izin aplikasi.</p>
  </section>;
}
