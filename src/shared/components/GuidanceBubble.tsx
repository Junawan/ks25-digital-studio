"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";

export default function GuidanceBubble({ storageKey, text }: { storageKey: string; text: string }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try { setVisible(window.localStorage.getItem(storageKey) !== "closed"); }
      catch { setVisible(true); }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [storageKey]);

  if (!visible) return null;

  return <span role="note" className="absolute left-1/2 top-full z-50 mt-3 flex w-max max-w-[min(260px,calc(100vw-2rem))] -translate-x-1/2 items-start gap-2 rounded-xl bg-violet-700 px-3.5 py-2.5 text-left text-xs font-semibold leading-5 text-white shadow-lg ring-1 ring-white/20">
    <span>{text}</span>
    <button type="button" aria-label="Tutup pesan bantuan" className="-mr-1 -mt-1 shrink-0 rounded p-0.5 hover:bg-white/15" onClick={() => { try { window.localStorage.setItem(storageKey, "closed"); } catch { /* Dismiss for this page view even when storage is unavailable. */ } setVisible(false); }}><X className="h-3.5 w-3.5" /></button>
    <span aria-hidden="true" className="absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 rounded-[2px] bg-violet-700" />
  </span>;
}
