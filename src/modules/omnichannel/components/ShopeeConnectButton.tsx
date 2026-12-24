"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, Store } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/core/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import type { ShopeeEnvironment } from "../shopee/config";

export default function ShopeeConnectButton({ disabled = false, environment = "sandbox" }: { disabled?: boolean; environment?: ShopeeEnvironment }) {
  const { user, loading: authLoading } = useAuth();
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const status = params.get("shopee");
    if (!status) return;
    const connectedEnvironment = params.get("environment") === "live" ? "Live" : "Sandbox";
    const reason = params.get("reason");
    if (status === "connected") toast.success(`Toko Shopee ${connectedEnvironment} berhasil dihubungkan.`);
    else {
      const reasons: Record<string, string> = {
        invalid_or_expired_state: "sesi otorisasi kedaluwarsa atau tidak cocok. Mulai hubungkan toko lagi dan selesaikan dalam 10 menit.",
        authorization_incomplete: "Shopee tidak mengirim kode otorisasi atau ID toko yang diperlukan.",
        invalid_shop: "ID toko yang dikirim Shopee tidak valid.",
        token_exchange_failed: "Shopee menolak pertukaran kode otorisasi menjadi token. Periksa izin aplikasi dan callback di Open Platform.",
        callback_failed: "callback aplikasi gagal menyimpan otorisasi. Coba lagi; jika berulang, periksa log deployment.",
      };
      toast.error(`Otorisasi Shopee gagal: ${reasons[reason ?? ""] ?? "alasan tidak diketahui"}`);
    }
    params.delete("shopee");
    params.delete("reason");
    params.delete("environment");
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
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ environment }),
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
      {starting ? "Membuka Shopee…" : `Hubungkan toko ${environment === "live" ? "Live" : "Sandbox"}`}
    </Button>
  );
}
