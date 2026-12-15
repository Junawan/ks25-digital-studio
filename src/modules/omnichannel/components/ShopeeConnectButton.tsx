"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, Store } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/core/providers/AuthProvider";
import { Button } from "@/components/ui/button";

export default function ShopeeConnectButton({ disabled = false }: { disabled?: boolean }) {
  const { user, loading: authLoading } = useAuth();
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const status = params.get("shopee");
    if (!status) return;
    if (status === "connected") toast.success("Toko uji Shopee berhasil dihubungkan.");
    else toast.error("Otorisasi Shopee belum berhasil. Coba lagi atau periksa konfigurasi callback.");
    params.delete("shopee");
    params.delete("reason");
    const query = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, []);

  async function connect() {
    if (!user || disabled || starting) return;
    setStarting(true);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch("/api/omnichannel/shopee/authorize", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const payload = await response.json().catch(() => null) as { url?: string; error?: string } | null;
      if (!response.ok || !payload?.url) {
        const message = payload?.error === "shopee_setup_incomplete"
          ? "Alamat callback Shopee belum dikonfigurasi."
          : payload?.error === "workspace_unavailable"
            ? "Akun ini belum memiliki workspace aktif."
            : "Tautan otorisasi Shopee gagal dibuat.";
        throw new Error(message);
      }
      window.location.assign(payload.url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Koneksi Shopee gagal dimulai.");
      setStarting(false);
    }
  }

  return (
    <Button type="button" onClick={() => void connect()} disabled={disabled || authLoading || !user || starting} className="bg-orange-600 text-white hover:bg-orange-700">
      {starting ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <Store className="mr-2 h-4 w-4" />}
      {starting ? "Membuka Shopee…" : "Hubungkan toko uji Shopee"}
    </Button>
  );
}
