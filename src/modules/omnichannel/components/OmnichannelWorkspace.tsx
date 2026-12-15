"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, CircleHelp, LayoutDashboard, LoaderCircle, Package, ShoppingBag, Store, Wifi } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useShopeeConnectedShops } from "../hooks/useShopeeConnectedShops";
import ShopeeConnectButton from "./ShopeeConnectButton";
import ShopeeProductCatalog from "./ShopeeProductCatalog";

type OmnichannelTab = "overview" | "products" | "orders" | "channels";

const tabs: Array<{ id: OmnichannelTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Ringkasan", icon: LayoutDashboard },
  { id: "products", label: "Produk", icon: Package },
  { id: "orders", label: "Pesanan", icon: ShoppingBag },
  { id: "channels", label: "Kanal", icon: Store },
];

export default function OmnichannelWorkspace({ canStartAuthorization }: { canStartAuthorization: boolean }) {
  const [activeTab, setActiveTab] = useState<OmnichannelTab>("overview");
  const [selectedShopId, setSelectedShopId] = useState("");
  const { shops, loading, error, reload } = useShopeeConnectedShops();
  const selectedShop = shops.find((shop) => shop.shopId === selectedShopId) ?? shops[0];

  return (
    <main className="mx-auto max-w-6xl space-y-6">
      <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Kembali ke dashboard
      </Link>

      <header className="flex flex-col justify-between gap-4 rounded-3xl bg-gradient-to-br from-orange-500 via-rose-500 to-violet-700 p-6 text-white shadow-lg sm:flex-row sm:items-center sm:p-8">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/15 px-3 py-1.5 text-xs font-semibold"><Wifi className="h-3.5 w-3.5" /> KS25 Omnichannel</span>
          <h1 className="mt-4 text-3xl font-bold tracking-tight">Kelola kanal penjualan</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-white/90">Lihat produk dan toko marketplace dalam satu ruang kerja. Otorisasi sandbox sudah aktif untuk pengujian.</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="rounded-full border border-white/30 bg-white/10 px-3 py-2 text-xs font-semibold">MODE SANDBOX</span>
          <ShopeeConnectButton disabled={!canStartAuthorization} />
        </div>
      </header>

      <nav aria-label="Navigasi Omnichannel" className="flex gap-1 overflow-x-auto rounded-2xl border bg-card p-1.5 shadow-sm">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition ${activeTab === id ? "bg-violet-100 text-violet-800" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}>
            <Icon className="h-4 w-4" />{label}
          </button>
        ))}
      </nav>

      {activeTab === "overview" && <section className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <article className="rounded-2xl border bg-card p-5 shadow-sm"><p className="text-sm text-muted-foreground">Toko terhubung</p><p className="mt-2 text-3xl font-bold">{loading ? "—" : shops.length}</p><p className="mt-1 text-xs text-muted-foreground">Akses sandbox Shopee</p></article>
          <article className="rounded-2xl border bg-card p-5 shadow-sm"><p className="text-sm text-muted-foreground">Katalog</p><p className="mt-2 text-lg font-semibold">Baca dari marketplace</p><p className="mt-1 text-xs text-muted-foreground">Pembaruan ke Shopee belum diaktifkan</p></article>
          <article className="rounded-2xl border bg-card p-5 shadow-sm"><p className="text-sm text-muted-foreground">Kanal berikutnya</p><p className="mt-2 text-lg font-semibold">Tokopedia · TikTok Shop</p><p className="mt-1 text-xs text-muted-foreground">Disiapkan setelah alur Shopee tervalidasi</p></article>
        </div>
        <div className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="font-semibold">Toko Shopee</h2><p className="mt-1 text-sm text-muted-foreground">Koneksi sandbox digunakan untuk menguji alur produk.</p></div>
            <Button type="button" variant="outline" size="sm" onClick={() => void reload()} disabled={loading}><LoaderCircle className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : "hidden"}`} />Segarkan status</Button>
          </div>
          {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
          {loading ? <p className="mt-4 text-sm text-muted-foreground">Memuat toko…</p> : shops.length ? <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {shops.map((shop) => <div key={shop.shopId} className="flex items-center gap-3 rounded-xl border bg-muted/20 p-4"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800"><Store className="h-5 w-5" /></span><div><p className="text-sm font-semibold">Shop ID {shop.shopId}</p><p className="text-xs text-muted-foreground">Tersambung · Sandbox</p></div></div>)}
          </div> : <div className="mt-4 flex flex-col items-start gap-3 rounded-xl border border-dashed p-5"><p className="text-sm text-muted-foreground">Belum ada toko Shopee yang terhubung.</p><ShopeeConnectButton disabled={!canStartAuthorization} /></div>}
          <div className="mt-4 flex items-start gap-2 rounded-xl bg-violet-50 p-3 text-xs leading-5 text-violet-950"><CircleHelp className="mt-0.5 h-4 w-4 shrink-0" />Koneksi sandbox terpisah dari toko live. Modul hanya membaca katalog selama tahap uji.</div>
        </div>
      </section>}

      {activeTab === "products" && <section className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div><h2 className="text-lg font-semibold">Produk marketplace</h2><p className="mt-1 text-sm text-muted-foreground">Katalog tampil di modul ini; tidak ada halaman detail produk terpisah.</p></div>
          {shops.length > 1 && <label className="text-sm"><span className="sr-only">Pilih toko</span><select className="h-10 rounded-lg border bg-background px-3" value={selectedShop?.shopId ?? ""} onChange={(event) => setSelectedShopId(event.target.value)}>{shops.map((shop) => <option key={shop.shopId} value={shop.shopId}>Shop {shop.shopId}</option>)}</select></label>}
        </div>
        {loading ? <p className="mt-5 text-sm text-muted-foreground">Memuat koneksi toko…</p> : selectedShop ? <div className="mt-5"><div className="mb-3 flex items-center gap-2 text-sm"><Store className="h-4 w-4 text-emerald-700" /><span className="font-medium">Shop ID {selectedShop.shopId}</span><span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Sandbox</span></div><ShopeeProductCatalog key={selectedShop.shopId} shopId={selectedShop.shopId} /></div> : <div className="mt-5 rounded-xl border border-dashed p-6 text-center"><p className="text-sm text-muted-foreground">Hubungkan toko Shopee terlebih dahulu untuk melihat katalog.</p><Button type="button" className="mt-3" onClick={() => setActiveTab("channels")}>Buka kanal</Button></div>}
      </section>}

      {activeTab === "orders" && <section className="rounded-2xl border bg-card p-6 shadow-sm"><div className="flex items-start gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800"><ShoppingBag className="h-5 w-5" /></span><div><h2 className="font-semibold">Pesanan marketplace</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">Tampilan pesanan menjadi tahap berikutnya setelah pembacaan katalog Shopee terverifikasi. Saat ini belum ada data pesanan yang ditarik atau diubah.</p></div></div></section>}

      {activeTab === "channels" && <section className="space-y-4 rounded-2xl border bg-card p-5 shadow-sm sm:p-6"><div><h2 className="text-lg font-semibold">Kanal penjualan</h2><p className="mt-1 text-sm text-muted-foreground">Hubungkan marketplace dan kelola status koneksinya di sini.</p></div>
        <div className="flex flex-col justify-between gap-4 rounded-xl border p-4 sm:flex-row sm:items-center"><div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><Store className="h-5 w-5" /></span><div><h3 className="font-semibold">Shopee</h3><p className="text-xs text-muted-foreground">{shops.length ? `${shops.length} toko sandbox terhubung` : "Belum ada toko terhubung"}</p></div></div><ShopeeConnectButton disabled={!canStartAuthorization} /></div>
        <div className="flex items-center gap-3 rounded-xl border border-dashed p-4 opacity-70"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-muted-foreground"><Store className="h-5 w-5" /></span><div><h3 className="font-semibold">Tokopedia · TikTok Shop</h3><p className="text-xs text-muted-foreground">Kanal tambahan menyusul setelah validasi Shopee.</p></div></div>
      </section>}
    </main>
  );
}
