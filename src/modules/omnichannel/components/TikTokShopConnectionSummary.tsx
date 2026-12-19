"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, RefreshCw, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/core/providers/AuthProvider";
import type { ShopeeEnvironment } from "../shopee/config";

interface TikTokShopSummary {
  shopId: string;
  name: string;
  region: string;
  sellerType: string;
}

export default function TikTokShopConnectionSummary({ configured, environment, onShopCountChange }: {
  configured: boolean;
  environment: ShopeeEnvironment;
  onShopCountChange?: (count: number | null) => void;
}) {
  const { user } = useAuth();
  const [shops, setShops] = useState<TikTokShopSummary[]>([]);
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const visibleShops = shops.filter((shop) => {
    const isSandbox = /^SANDBOX(?:_|$)/i.test(shop.name);
    return environment === "sandbox" ? isSandbox : !isSandbox;
  });

  const refresh = useCallback(async () => {
    if (!configured) {
      onShopCountChange?.(0);
      return;
    }
    if (!user) {
      onShopCountChange?.(null);
      return;
    }
    setLoading(true);
    setError("");
    onShopCountChange?.(null);
    try {
      const response = await fetch("/api/omnichannel/tiktok/shops", {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        cache: "no-store",
      });
      const result = await response.json().catch(() => null) as {
        shops?: TikTokShopSummary[];
        warning?: string;
        error?: string;
      } | null;
      if (!response.ok) throw new Error(result?.error ?? "Daftar toko TikTok gagal dimuat.");
      const loadedShops = Array.isArray(result?.shops) ? result.shops : [];
      setShops(loadedShops);
      onShopCountChange?.(loadedShops.filter((shop) => {
        const isSandbox = /^SANDBOX(?:_|$)/i.test(shop.name);
        return environment === "sandbox" ? isSandbox : !isSandbox;
      }).length);
      setWarning(result?.warning ?? "");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Daftar toko TikTok gagal dimuat.");
      onShopCountChange?.(null);
    } finally {
      setLoading(false);
    }
  }, [configured, environment, onShopCountChange, user]);

  useEffect(() => { void refresh(); }, [refresh]);

  return <div className="w-full sm:w-auto sm:min-w-64">
    {loading ? <p className="flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="h-3.5 w-3.5 animate-spin" />Memeriksa otorisasi toko…</p>
      : visibleShops.length ? <div className="space-y-1">
        {visibleShops.map((shop) => {
          const developmentShop = /^SANDBOX(?:_|$)/i.test(shop.name);
          return <div key={shop.shopId} className="flex flex-wrap items-center gap-1.5 text-xs">
            <Store className="h-3.5 w-3.5 text-emerald-700" />
            <span className="font-medium text-emerald-700">{shop.name} · ID {shop.shopId} · Terhubung</span>
            <span className={`rounded-full px-2 py-0.5 font-semibold ${developmentShop ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"}`}>{developmentShop ? "DEVELOPMENT SHOP" : "TIKTOK SHOP"}</span>
          </div>;
        })}
        {warning && <p role="status" className="text-xs text-amber-800">Sebagian koneksi perlu diperiksa: {warning}</p>}
      </div>
      : <p className="text-xs text-muted-foreground">{error ? `Status toko belum dapat dimuat: ${error}` : warning ? `Daftar toko gagal dimuat (${warning}).` : configured && shops.length ? `Belum ada toko TikTok untuk mode ${environment === "sandbox" ? "Test / Sandbox" : "Live"}.` : configured ? "Belum ada toko yang terbaca. Segarkan untuk mencoba lagi." : "Konfigurasi TikTok belum tersedia di deployment ini."}</p>}
    <Button type="button" variant="ghost" size="sm" className="mt-1 h-7 px-2 text-xs" onClick={() => void refresh()} disabled={!configured || loading}>
      <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />Segarkan status TikTok
    </Button>
  </div>;
}
