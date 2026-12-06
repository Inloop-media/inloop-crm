"use client";
// "Download" on the content calendar: the month as an Excel-friendly CSV, or a print page to save as PDF.
import { useEffect, useRef, useState } from "react";
import Icon from "@/components/Icon";

export default function DownloadMonth({ brandId, month }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  const q = `brand=${brandId}&month=${month}`;
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} className="btn-ghost btn-sm" aria-expanded={open}>
        <Icon name="download" size={13} /> Download month
      </button>
      {open && (
        <div className="pop absolute right-0 top-full z-30 mt-1.5 flex w-56 max-w-[calc(100vw-32px)] flex-col p-1.5 text-[13px]">
          <a href={`/calendar/export?${q}`} onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-panel-2">
            <Icon name="file" size={14} className="text-emerald-400" /> Excel sheet (.csv)
          </a>
          <a href={`/print/calendar?${q}&auto=1`} target="_blank" rel="noreferrer" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-panel-2">
            <Icon name="file" size={14} className="text-rose-400" /> PDF (print)
          </a>
        </div>
      )}
    </div>
  );
}
