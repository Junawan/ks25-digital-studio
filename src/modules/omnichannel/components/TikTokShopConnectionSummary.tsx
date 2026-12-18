"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, RefreshCw, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/core/providers/AuthProvider";

interface TikTokShopSummary {
  shopId: string;
  name: string;
  region: string;
  sellerType: string;
}

export default function TikTokShopConnectionSummary({ configured }: { configured: boolean }) {
  const { user } = useAuth();
  const [shops, setShops] = useState<TikTokShopSummary[]>([]);
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!configured || !user) return;
    setLoading(true);
    setError("");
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
      setShops(Array.isArray(result?.shops) ? result.shops : []);
      setWarning(result?.warning ?? "");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Daftar toko TikTok gagal dimuat.");
    } finally {
      setLoading(false);
    }
  }, [configured, user]);

  useEffect(() => { void refresh(); }, [refresh]);

  return <div className="w-full sm:w-auto sm:min-w-64">
    {loading ? <p className="flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="h-3.5 w-3.5 animate-spin" />Memeriksa otorisasi toko…</p>
      : shops.length ? <div className="space-y-1">
        {shops.map((shop) => <p key={shop.shopId} className="flex items-center gap-1.5 text-xs font-medium text-emerald-700"><Store className="h-3.5 w-3.5" />{shop.name} · ID {shop.shopId} · Terhubung</p>)}
        {warning && <p role="status" className="text-xs text-amber-800">Sebagian koneksi perlu diperiksa: {warning}</p>}
      </div>
      : <p className="text-xs text-muted-foreground">{error ? `Status toko belum dapat dimuat: ${error}` : warning ? `Otorisasi tersimpan, tetapi daftar toko gagal dimuat (${warning}).` : configured ? "Belum ada toko yang terbaca. Segarkan untuk mencoba lagi." : "Konfigurasi TikTok belum tersedia di deployment ini."}</p>}
    <Button type="button" variant="ghost" size="sm" className="mt-1 h-7 px-2 text-xs" onClick={() => void refresh()} disabled={!configured || loading}>
      <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />Segarkan status TikTok
    </Button>
  </div>;
}
