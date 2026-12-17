"use client";

import { useState } from "react";
import { Download, ShieldCheck } from "lucide-react";
import { auth } from "@/core/firebase";
import { Button } from "@/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import {
  DEFAULT_EXPORT_SETTINGS,
  EXPORT_LABELS,
  EXPORT_TYPES,
  WEEKDAYS,
  type DataExportSettings as Settings,
  type ExportType,
} from "./data-export.types";

export default function DataExportSettings({ companyId }: { companyId: string }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_EXPORT_SETTINGS);
  const [pin, setPin] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function request(action: "load" | "save") {
    const user = auth.currentUser;
    if (!user) throw new Error("Sesi masuk sudah berakhir. Silakan masuk kembali.");
    const response = await fetch("/api/profile/data-export-settings", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
      body: JSON.stringify({ action, companyId, pin, ...(action === "save" ? { settings } : {}) }),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "Pengaturan belum dapat diproses.");
    return body as { settings?: Settings };
  }

  async function unlock(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const result = await request("load");
      if (result.settings) setSettings(result.settings);
      setUnlocked(true); setExpanded(true); setMessage("Akses admin berhasil diverifikasi.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "PIN admin belum dapat diverifikasi."); }
    finally { setBusy(false); }
  }

  async function save() {
    setBusy(true); setMessage("");
    try { await request("save"); setMessage("Jadwal ekspor berhasil disimpan."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Pengaturan belum dapat disimpan."); }
    finally { setBusy(false); }
  }

  function changeSchedule(type: ExportType, patch: Partial<Settings["schedules"][ExportType]>) {
    setSettings((current) => ({ ...current, schedules: { ...current.schedules, [type]: { ...current.schedules[type], ...patch } } }));
  }

  return <section className="mt-5 rounded-xl border p-3">
    <button type="button" className="flex w-full items-center gap-2 text-left text-sm font-semibold" onClick={() => { if (expanded) { setUnlocked(false); setPin(""); setMessage(""); } setExpanded(!expanded); }}>
      <Download className="h-4 w-4" /> Unduh & kirim data otomatis
    </button>
    <p className="mt-1 text-xs text-muted-foreground">Atur jadwal file Excel dan email penerima. Akses pengaturan memerlukan PIN admin.</p>
    {expanded && <div className="mt-4 space-y-4">
      {!unlocked ? <form onSubmit={(event) => void unlock(event)} className="space-y-3 rounded-lg bg-muted/40 p-3">
        <div className="flex items-center gap-2 text-sm"><ShieldCheck className="h-4 w-4 text-primary" /> Verifikasi admin atau pemilik</div>
        <label className="block text-sm">PIN admin<Input className="mt-1" type="password" inputMode="numeric" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 12))} required /></label>
        <Button className="w-full" disabled={busy}>{busy ? "Memeriksa…" : "Verifikasi PIN"}</Button>
      </form> : <>
        <label className="block text-sm">Email penerima<Input className="mt-1" type="email" placeholder="pemilik@contoh.com" value={settings.email} onChange={(event) => setSettings((current) => ({ ...current, email: event.target.value }))} /></label>
        <div className="space-y-3">{EXPORT_TYPES.map((type) => {
          const schedule = settings.schedules[type];
          return <div key={type} className="rounded-lg border p-3">
            <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={schedule.enabled} onChange={(event) => changeSchedule(type, { enabled: event.target.checked })} />{EXPORT_LABELS[type]}</label>
            {schedule.enabled && <div className="mt-3 space-y-3">
              <label className="block text-sm">Waktu (WIB)<Input className="mt-1 w-36" type="time" value={schedule.time} onChange={(event) => changeSchedule(type, { time: event.target.value })} /></label>
              <label className="block text-sm">Frekuensi<select className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm" value={schedule.frequency} onChange={(event) => changeSchedule(type, { frequency: event.target.value as "weekly" | "monthly" })}><option value="weekly">Mingguan</option><option value="monthly">Bulanan</option></select></label>
              {schedule.frequency === "weekly" ? <label className="block text-sm">Hari pengiriman<select className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm" value={schedule.weekDay} onChange={(event) => changeSchedule(type, { weekDay: Number(event.target.value) })}>{WEEKDAYS.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label> : <label className="block text-sm">Tanggal pengiriman<Input className="mt-1 w-28" type="number" min={1} max={28} value={schedule.monthDay} onChange={(event) => changeSchedule(type, { monthDay: Math.min(28, Math.max(1, Number(event.target.value))) })} /><span className="mt-1 block text-xs text-muted-foreground">Pilih tanggal 1–28 agar berlaku di semua bulan.</span></label>}
            </div>}
          </div>;
        })}</div>
        <div className="flex gap-2"><Button className="flex-1" onClick={() => void save()} disabled={busy}>{busy ? "Menyimpan…" : "Simpan jadwal"}</Button><Button variant="outline" onClick={() => { setUnlocked(false); setPin(""); setMessage(""); }} disabled={busy}>Kunci</Button></div>
      </>}
      {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
      <p className="text-xs leading-5 text-muted-foreground">Email dikirim lewat Google Apps Script. Saat aplikasi mobile aktif, file Excel yang belum terunduh akan dicoba diunduh; jika jadwal terlewat, proses dilanjutkan saat aplikasi dibuka kembali.</p>
    </div>}
  </section>;
}
