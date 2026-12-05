"use client";

import { useEffect, useState, type ReactNode } from "react";
import { doc, getDoc } from "firebase/firestore";
import { ShieldCheck } from "lucide-react";
import { db } from "@/core/firebase";
import { useWorkspace } from "@/core/workspace/WorkspaceProvider";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";

function toHex(bytes: Uint8Array) { return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""); }
async function hashPin(pin: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const saltBuffer = new ArrayBuffer(salt.byteLength); new Uint8Array(saltBuffer).set(salt);
  const out = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: saltBuffer, iterations: 120000 }, key, 256);
  return toHex(new Uint8Array(out));
}

export function usePosAdminAccess() {
  const { workspace } = useWorkspace();
  const companyId = workspace?.company.id;
  const privileged = workspace?.user.role === "owner" || workspace?.user.role === "admin";
  const [allowed, setAllowed] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => { setAllowed(privileged); }, [privileged, companyId]);
  return { allowed: allowed || privileged, ready, setReady, companyId };
}

export default function PosAdminGate({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  const { workspace } = useWorkspace();
  const companyId = workspace?.company.id;
  const privileged = workspace?.user.role === "owner" || workspace?.user.role === "admin";
  const [allowed, setAllowed] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => { setAllowed(privileged); }, [privileged, companyId]);
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (!companyId) return;
    setLoading(true); setError("");
    try {
      const snapshot = await getDoc(doc(db, "attendance_admin_pin", encodeURIComponent(companyId)));
      if (!snapshot.exists()) { setError("PIN admin belum dibuat di menu Admin Absensi."); return; }
      const data = snapshot.data();
      const salt = Uint8Array.from((String(data.salt).match(/.{1,2}/g) || []).map((x) => parseInt(x, 16)));
      if (await hashPin(pin, salt) !== data.hash) { setError("PIN admin tidak sesuai."); return; }
      setAllowed(true);
    } catch { setError("PIN belum dapat diverifikasi. Periksa koneksi lalu coba lagi."); }
    finally { setLoading(false); }
  }
  if (allowed || privileged) return <>{children}</>;
  return <div className="space-y-6">{fallback}<section className="mx-auto max-w-md rounded-xl border bg-card p-5 shadow-sm"><ShieldCheck className="h-9 w-9 text-primary"/><h2 className="mt-2 text-xl font-semibold">Akses admin</h2><p className="mt-1 text-sm text-muted-foreground">Masukkan PIN admin yang digunakan di menu Admin Absensi untuk melihat data.</p><form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3"><label className="block text-sm">PIN admin<Input autoComplete="current-password" type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 12))} required /></label>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<Button className="w-full" disabled={loading}>{loading ? "Memeriksa…" : "Buka data"}</Button></form></section></div>;
}
