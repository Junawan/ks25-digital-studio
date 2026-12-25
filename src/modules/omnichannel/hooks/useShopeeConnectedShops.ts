"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/core/providers/AuthProvider";
import type { ShopeeEnvironment } from "../shopee/config";

export interface ConnectedShopeeShop {
  shopId: string;
  name: string;
  environment: ShopeeEnvironment;
  updatedAt: string | null;
}

export function useShopeeConnectedShops() {
  const { user, loading: authLoading } = useAuth();
  const [shops, setShops] = useState<ConnectedShopeeShop[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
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
      const payload = await response.json().catch(() => null) as { shops?: ConnectedShopeeShop[] } | null;
      if (!response.ok || !payload || !Array.isArray(payload.shops)) throw new Error("Daftar toko Shopee gagal dimuat.");
      setShops(payload.shops);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Daftar toko Shopee gagal dimuat.");
    } finally {
      setLoading(false);
    }
  }, [authLoading, user]);

  useEffect(() => { void reload(); }, [reload]);
  return { shops, loading: loading || authLoading, error, reload };
}
