"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, Store } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/core/providers/AuthProvider";
import { Button } from "@/components/ui/button";

export default function TikTokConnectButton() {
  const { user, loading } = useAuth();
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const status = params.get("tiktok");
    if (!status) return;
    const reason = params.get("tiktok_reason");
    const messages: Record<string, string> = {
      connected: "TikTok Shop berhasil diotorisasi. Tahap berikutnya memuat daftar toko.",
      provider_denied: "TikTok tidak menyelesaikan otorisasi. Pastikan Anda menyetujui permintaan akses dan masuk dengan akun Seller Center toko yang benar.",
      callback_incomplete: "TikTok kembali tanpa kode otorisasi lengkap. Coba mulai ulang dari tombol Hubungkan toko dan selesaikan alurnya di tab yang sama.",
      redirect_mismatch: "Alamat callback tidak cocok. Samakan URL callback di Partner Center dengan TIKTOK_REDIRECT_URI pada Vercel, lalu redeploy.",
      state_invalid: "Sesi otorisasi tidak valid atau sudah kedaluwarsa. Mulai ulang prosesnya.",
      token_failed: "TikTok Shop belum memberikan token seller yang valid. Periksa status aplikasi dan cakupan API.",
      setup: "Konfigurasi TikTok Shop belum lengkap di server.",
    };
    let message = messages[status] ?? "Otorisasi TikTok Shop gagal.";
    if (status === "token_failed" && reason?.startsWith("provider_code_")) message += ` Kode balasan TikTok: ${reason.slice("provider_code_".length)}.`;
    if (status === "token_failed" && reason === "no_provider_code") message += " TikTok tidak mengembalikan kode balasan.";
    if (status === "connected") toast.success(message);
    else toast.error(message);
    params.delete("tiktok");
    params.delete("tiktok_reason");
    const query = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, []);

  async function connect() {
    if (!user || starting) return;
    setStarting(true);
    try {
      const response = await fetch("/api/omnichannel/tiktok/authorize", {
        method: "POST",
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      });
      const payload = await response.json().catch(() => null) as { url?: string; error?: string } | null;
      if (!response.ok || !payload?.url) {
        const message = payload?.error === "tiktok_setup_incomplete"
          ? "Kunci aplikasi dan tautan otorisasi TikTok Shop belum dikonfigurasi di server."
          : payload?.error === "workspace_unavailable"
            ? "Akun ini belum memiliki ruang kerja aktif."
            : "Tautan otorisasi TikTok Shop gagal dibuat.";
        throw new Error(message);
      }
      window.location.assign(payload.url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Koneksi TikTok Shop gagal dimulai.");
      setStarting(false);
    }
  }

  return <Button type="button" onClick={() => void connect()} disabled={loading || !user || starting} variant="outline">
    {starting ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <Store className="mr-2 h-4 w-4" />}
    {starting ? "Membuka TikTok Shop…" : "Hubungkan toko TikTok Shop"}
  </Button>;
}
