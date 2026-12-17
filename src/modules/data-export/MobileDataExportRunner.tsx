"use client";

import { useEffect } from "react";
import { auth } from "@/core/firebase";
import { useWorkspace } from "@/core/workspace/WorkspaceProvider";

export default function MobileDataExportRunner() {
  const { workspace } = useWorkspace();
  useEffect(() => {
    const companyId = workspace?.company.id;
    if (!companyId || !auth.currentUser) return;
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== "visible" || !auth.currentUser) return;
      busy = true;
      try {
        const response = await fetch("/api/mobile/data-exports/download", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` },
          body: JSON.stringify({ companyId }),
        });
        if (!response.ok) return;
        const result = await response.json() as { files?: Array<{ filename: string; base64: string; runId: string }> };
        const downloaded: string[] = [];
        for (const file of result.files ?? []) {
          const bytes = Uint8Array.from(atob(file.base64), (character) => character.charCodeAt(0));
          const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
          const link = document.createElement("a");
          link.href = url; link.download = file.filename; link.style.display = "none";
          document.body.appendChild(link); link.click(); link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
          downloaded.push(file.runId);
          await new Promise((resolve) => window.setTimeout(resolve, 500));
        }
        if (downloaded.length && auth.currentUser) await fetch("/api/mobile/data-exports/download", {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` },
          body: JSON.stringify({ companyId, downloadedRunIds: downloaded }),
        });
      } catch (error) { console.warn("Pengecekan unduhan terjadwal gagal:", error); }
      finally { busy = false; }
    };
    void check();
    const timer = window.setInterval(() => void check(), 60_000);
    const onVisibility = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("focus", onVisibility); };
  }, [workspace?.company.id]);
  return null;
}
