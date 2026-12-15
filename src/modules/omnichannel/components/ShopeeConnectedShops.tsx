"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, LoaderCircle, Store } from "lucide-react";
import { useAuth } from "@/core/providers/AuthProvider";

interface ConnectedShop {
  shopId: string;
  environment: string;
  updatedAt: string | null;
}

export default function ShopeeConnectedShops() {
  const { user, loading: authLoading } = useAuth();
  const [shops, setShops] = useState<ConnectedShop[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (authLoading) return;
      if (!user) {
        setShops([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError("");
      try {
        const token = await user.getIdToken();
        const response = await fetch("/api/omnichannel/shopee/shops", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const payload = await response.json().catch(() => null) as { shops?: ConnectedShop[] } | null;
        if (!response.ok || !payload || !Array.isArray(payload.shops)) throw new Error("Daftar toko Shopee gagal dimuat.");
        if (!cancelled) setShops(payload.shops);
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Daftar toko Shopee gagal dimuat.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [authLoading, user]);

  if (loading) return <div className="flex items-center gap-2 rounded-2xl border bg-card p-4 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" /> Memeriksa toko Shopee…</div>;
  if (error) return <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">{error}</div>;
  if (!shops.length) return null;

  return (
    <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
      <div className="flex items-center gap-2 text-emerald-900">
        <CheckCircle2 className="h-5 w-5" />
        <h2 className="font-semibold">Toko sandbox terhubung</h2>
      </div>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {shops.map((shop) => (
          <li key={shop.shopId} className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-white p-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800"><Store className="h-5 w-5" /></span>
            <span><span className="block text-sm font-semibold text-foreground">Shop ID {shop.shopId}</span><span className="text-xs text-muted-foreground">Sandbox · token tersimpan aman di server</span></span>
          </li>
        ))}
      </ul>
    </section>
  );
}
