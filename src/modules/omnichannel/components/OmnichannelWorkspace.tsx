"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, CircleHelp, LayoutDashboard, LoaderCircle, Package, Percent, ShoppingBag, Store, Wifi } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ShopeeEnvironment } from "../shopee/config";
import { useShopeeConnectedShops } from "../hooks/useShopeeConnectedShops";
import ShopeeConnectButton from "./ShopeeConnectButton";
import ShopeeOrderManager from "./ShopeeOrderManager";
import ShopeeProductCatalog from "./ShopeeProductCatalog";
import ShopeePromotionManager from "./ShopeePromotionManager";
import TikTokConnectButton from "./TikTokConnectButton";
import TikTokShopCatalog from "./TikTokShopCatalog";
import TikTokShopConnectionSummary from "./TikTokShopConnectionSummary";

type OmnichannelTab = "overview" | "products" | "orders" | "promotions" | "channels";

const tabs: Array<{ id: OmnichannelTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Ringkasan", icon: LayoutDashboard },
  { id: "products", label: "Produk", icon: Package },
  { id: "orders", label: "Pesanan", icon: ShoppingBag },
  { id: "promotions", label: "Promosi", icon: Percent },
  { id: "channels", label: "Kanal", icon: Store },
];

export default function OmnichannelWorkspace({ environmentAvailable, tiktokConfigured }: { environmentAvailable: Record<ShopeeEnvironment, boolean>; tiktokConfigured: boolean }) {
  const [activeTab, setActiveTab] = useState<OmnichannelTab>("overview");
  const [selectedEnvironment, setSelectedEnvironment] = useState<ShopeeEnvironment>(environmentAvailable.live ? "live" : "sandbox");
  const [selectedShopId, setSelectedShopId] = useState("");
  const [productChannel, setProductChannel] = useState<"shopee" | "tiktok">("shopee");
  const [tiktokShopCount, setTiktokShopCount] = useState<number | null>(null);
  const { shops, loading, error, reload } = useShopeeConnectedShops();
  const environmentShops = shops.filter((shop) => shop.environment === selectedEnvironment);
  const selectedShop = environmentShops.find((shop) => shop.shopId === selectedShopId) ?? environmentShops[0];
  const environmentLabel = selectedEnvironment === "live" ? "Live" : "Sandbox";

  return (
    <main className="mx-auto max-w-6xl space-y-6">
      <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Kembali ke dashboard
      </Link>

      <header className="flex flex-col justify-between gap-4 rounded-3xl bg-gradient-to-br from-orange-500 via-rose-500 to-violet-700 p-6 text-white shadow-lg sm:flex-row sm:items-center sm:p-8">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/15 px-3 py-1.5 text-xs font-semibold"><Wifi className="h-3.5 w-3.5" /> KS25 Omnichannel</span>
          <h1 className="mt-4 text-3xl font-bold tracking-tight">Kelola kanal penjualan</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-white/90">Pantau toko dan katalog marketplace dalam satu ruang kerja. Mode yang dipilih berlaku untuk semua kanal.</p>
        </div>
        <div className="flex shrink-0 flex-col gap-2">
          <span className="text-xs font-semibold text-white/90">Mode semua marketplace</span>
          <div role="group" aria-label="Pilih mode toko untuk semua marketplace" className="inline-flex rounded-xl border border-white/30 bg-white/10 p-1">
            <button type="button" aria-pressed={selectedEnvironment === "sandbox"} onClick={() => setSelectedEnvironment("sandbox")}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${selectedEnvironment === "sandbox" ? "bg-white text-violet-800 shadow-sm" : "text-white hover:bg-white/15"}`}>Test / Sandbox</button>
            <button type="button" aria-pressed={selectedEnvironment === "live"} onClick={() => setSelectedEnvironment("live")}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${selectedEnvironment === "live" ? "bg-white text-violet-800 shadow-sm" : "text-white hover:bg-white/15"}`}>Live</button>
          </div>
        </div>
      </header>

      <nav aria-label="Navigasi Omnichannel" className="flex flex-wrap gap-1 rounded-2xl border bg-card p-1.5 shadow-sm">
        {tabs.map(({ id, label, icon: Icon }) => (
          <span key={id} className="relative inline-flex shrink-0">
            {id === "channels" && activeTab !== "channels" && <span role="note" className="absolute bottom-full right-0 z-20 mb-3 w-max max-w-[220px] rounded-xl bg-violet-700 px-3.5 py-2.5 text-center text-xs font-semibold leading-5 text-white shadow-lg ring-1 ring-white/20">
              Hubungkan toko kamu di sini
              <span aria-hidden="true" className="absolute -bottom-1.5 right-5 h-3 w-3 rotate-45 rounded-[2px] bg-violet-700" />
            </span>}
            <button type="button" role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition ${activeTab === id ? "bg-violet-100 text-violet-800" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}>
              <Icon className="h-4 w-4" />{label}
            </button>
          </span>
        ))}
      </nav>

      {activeTab === "overview" && <section className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <article className="rounded-2xl border bg-card p-5 shadow-sm"><p className="text-sm text-muted-foreground">Total toko terhubung · {environmentLabel}</p><p className="mt-2 text-3xl font-bold">{loading || tiktokShopCount === null ? "—" : environmentShops.length + tiktokShopCount}</p><p className="mt-1 text-xs text-muted-foreground">Shopee {loading ? "—" : environmentShops.length} · TikTok {tiktokShopCount === null ? "memuat" : tiktokShopCount}</p></article>
          <article className="rounded-2xl border bg-card p-5 shadow-sm"><p className="text-sm text-muted-foreground">Katalog</p><p className="mt-2 text-lg font-semibold">Baca langsung dari marketplace</p><p className="mt-1 text-xs text-muted-foreground">Pilih Shopee atau TikTok Shop di tab Produk.</p></article>
        </div>
        <div className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="font-semibold">Toko Shopee · {environmentLabel}</h2><p className="mt-1 text-sm text-muted-foreground">Daftar toko untuk mode global yang sedang dipilih.</p></div>
            <Button type="button" variant="outline" size="sm" onClick={() => void reload()} disabled={loading}><LoaderCircle className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : "hidden"}`} />Segarkan status</Button>
          </div>
          {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          {loading ? <p className="mt-4 text-sm text-muted-foreground">Memuat toko…</p> : environmentShops.length ? <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {environmentShops.map((shop) => <div key={`${shop.environment}-${shop.shopId}`} className="flex items-center gap-3 rounded-xl border bg-muted/20 p-4"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800"><Store className="h-5 w-5" /></span><div><p className="text-sm font-semibold">Shop ID {shop.shopId}</p><p className="text-xs text-muted-foreground">Tersambung · {shop.environment === "live" ? "Live" : "Sandbox"}</p></div><span className={`ml-auto rounded-full px-2.5 py-1 text-xs font-semibold ${shop.environment === "live" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>{shop.environment === "live" ? "LIVE" : "SANDBOX"}</span></div>)}
          </div> : <div className="mt-4 flex flex-col items-start gap-3 rounded-xl border border-dashed p-5"><p className="text-sm text-muted-foreground">Belum ada toko Shopee yang terhubung.</p>{environmentAvailable[selectedEnvironment] && <ShopeeConnectButton environment={selectedEnvironment} />}</div>}
          {!environmentAvailable.live && <div className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-950"><CircleHelp className="mt-0.5 h-4 w-4 shrink-0" /><span>Mode Live belum siap. Setelah aplikasi Shopee disetujui untuk Go Live, tambahkan <code>SHOPEE_LIVE_PARTNER_ID</code>, <code>SHOPEE_LIVE_PARTNER_KEY</code>, dan <code>SHOPEE_LIVE_REDIRECT_URI</code> di konfigurasi server lalu deploy ulang.</span></div>}
        </div>
        <div className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
          <div className="mb-3"><h2 className="font-semibold">Toko TikTok Shop</h2><p className="mt-1 text-sm text-muted-foreground">Status otorisasi toko TikTok untuk ruang kerja ini.</p></div>
          <TikTokShopConnectionSummary configured={tiktokConfigured} environment={selectedEnvironment} onShopCountChange={setTiktokShopCount} />
        </div>
      </section>}

      {activeTab === "products" && <section className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div><h2 className="text-lg font-semibold">Produk marketplace</h2><p className="mt-1 text-sm text-muted-foreground">Katalog tampil di modul ini; tidak ada halaman detail produk terpisah.</p></div>
        </div>
        <div role="tablist" aria-label="Pilih kanal katalog" className="mt-4 inline-flex rounded-xl border bg-muted/40 p-1">
          <button type="button" role="tab" aria-selected={productChannel === "shopee"} onClick={() => setProductChannel("shopee")} className={`rounded-lg px-4 py-2 text-sm font-medium ${productChannel === "shopee" ? "bg-background shadow-sm" : "text-muted-foreground"}`}>Shopee</button>
          <button type="button" role="tab" aria-selected={productChannel === "tiktok"} onClick={() => setProductChannel("tiktok")} className={`rounded-lg px-4 py-2 text-sm font-medium ${productChannel === "tiktok" ? "bg-background shadow-sm" : "text-muted-foreground"}`}>TikTok Shop</button>
        </div>
        {productChannel === "tiktok" ? <div className="mt-5"><TikTokShopCatalog configured={tiktokConfigured} environment={selectedEnvironment} /></div> : <div className="mt-5">
          {environmentShops.length > 1 && <label className="mb-3 block text-sm"><span className="sr-only">Pilih toko</span><select className="h-10 rounded-lg border bg-background px-3" value={selectedShop?.shopId ?? ""} onChange={(event) => setSelectedShopId(event.target.value)}>{environmentShops.map((shop) => <option key={`${shop.environment}-${shop.shopId}`} value={shop.shopId}>Shop {shop.shopId}</option>)}</select></label>}
          {loading ? <p className="text-sm text-muted-foreground">Memuat koneksi toko…</p> : selectedShop ? <><div className="mb-3 flex items-center gap-2 text-sm"><Store className="h-4 w-4 text-emerald-700" /><span className="font-medium">Shop ID {selectedShop.shopId}</span><span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{environmentLabel}</span></div><ShopeeProductCatalog key={`${selectedShop.environment}-${selectedShop.shopId}`} shopId={selectedShop.shopId} environment={selectedEnvironment} /></> : <div className="rounded-xl border border-dashed p-6 text-center"><p className="text-sm text-muted-foreground">Hubungkan toko Shopee {environmentLabel} terlebih dahulu untuk melihat katalog.</p>{environmentAvailable[selectedEnvironment] ? <ShopeeConnectButton environment={selectedEnvironment} /> : <p className="mt-2 text-xs text-muted-foreground">Mode Live akan muncul setelah kredensial produksi tersedia.</p>}</div>}
        </div>}
      </section>}

      {activeTab === "orders" && <section className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">{selectedShop ? <ShopeeOrderManager key={`${selectedShop.environment}-${selectedShop.shopId}`} shopId={selectedShop.shopId} environment={selectedShop.environment} /> : <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed p-6"><div className="flex items-start gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800"><ShoppingBag className="h-5 w-5" /></span><div><h2 className="font-semibold">Pesanan marketplace</h2><p className="mt-1 text-sm text-muted-foreground">Hubungkan toko Shopee {environmentLabel} untuk memuat daftar pesanan.</p></div></div>{environmentAvailable[selectedEnvironment] && <ShopeeConnectButton environment={selectedEnvironment} />}</div>}</section>}

      {activeTab === "promotions" && (selectedShop ? <ShopeePromotionManager key={`${selectedShop.environment}-${selectedShop.shopId}`} shopId={selectedShop.shopId} environment={selectedShop.environment} /> : <section className="rounded-2xl border border-dashed p-6"><h2 className="font-semibold">Promosi Shopee</h2><p className="mt-1 text-sm text-muted-foreground">Hubungkan toko Shopee {environmentLabel} untuk melihat dan mengelola promosi.</p>{environmentAvailable[selectedEnvironment] && <div className="mt-3"><ShopeeConnectButton environment={selectedEnvironment} /></div>}</section>)}

      {activeTab === "channels" && <section className="space-y-4 rounded-2xl border bg-card p-5 shadow-sm sm:p-6"><div><h2 className="text-lg font-semibold">Kanal penjualan · {environmentLabel}</h2><p className="mt-1 text-sm text-muted-foreground">Mode {environmentLabel} berlaku untuk daftar toko dan koneksi semua marketplace.</p></div>
        <div className="flex flex-col justify-between gap-4 rounded-xl border p-4 sm:flex-row sm:items-center"><div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><Store className="h-5 w-5" /></span><div><h3 className="font-semibold">Shopee {environmentLabel}</h3><p className="text-xs text-muted-foreground">{environmentShops.length ? `${environmentShops.length} toko ${environmentLabel} terhubung` : "Belum ada toko terhubung"}</p></div></div>{environmentAvailable[selectedEnvironment] && <ShopeeConnectButton environment={selectedEnvironment} />}</div>
        <div className="flex flex-col justify-between gap-4 rounded-xl border p-4 sm:flex-row sm:items-center"><div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-800"><Store className="h-5 w-5" /></span><div><h3 className="font-semibold">TikTok Shop · {environmentLabel}</h3><p className="text-xs text-muted-foreground">{tiktokConfigured ? "Konfigurasi server tersedia. Hubungkan toko untuk mode yang dipilih." : "Konfigurasi koneksi belum terbaca pada deployment ini."}</p><TikTokShopConnectionSummary configured={tiktokConfigured} environment={selectedEnvironment} /></div></div><TikTokConnectButton /></div>
        {!tiktokConfigured && <div className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-950">Pengujian aplikasi yang belum terbit dapat dilakukan dengan akun Development Shop. Agar koneksi berfungsi di situs ini, pastikan <code>TIKTOK_APP_KEY</code>, <code>TIKTOK_APP_SECRET</code>, <code>TIKTOK_AUTHORIZATION_URL</code>, dan <code>TIKTOK_REDIRECT_URI</code> sudah diisi pada Environment Variables Vercel untuk deployment ini, lalu redeploy. Jangan kirim rahasia aplikasi melalui chat.</div>}
      </section>}
    </main>
  );
}
