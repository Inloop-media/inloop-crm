"use client";
// Pictures from a chat, full screen, one at a time like WhatsApp: the whole image fits the screen (never cropped),
// with arrows (and ← → keys, or a swipe on a phone) to go through every picture in that message, its name,
// "Open original", "Download" and close. Rendered on <body> so the chat's own box can't squeeze it.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "@/components/Icon";
import { small } from "@/lib/mediaThumb";

/** `file`: { name, href?, preview?, gallery?: [same], at?: index } or null. */
export default function ImageViewer({ file, onClose }) {
  const list = file?.gallery?.length ? file.gallery : file ? [file] : [];
  const [at, setAt] = useState(0);
  const [opened, setOpened] = useState(file);
  // A new picture was opened: start from it (adjusting state while rendering, not in an effect)
  if (opened !== file) {
    setOpened(file);
    setAt(file?.at || 0);
  }
  const n = list.length;
  const go = (d) => setAt((i) => (i + d + n) % n);
  const touch = useRef(null);

  useEffect(() => {
    if (!file) return;
    const key = (e) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") setAt((i) => (i + 1) % Math.max(n, 1));
      if (e.key === "ArrowLeft") setAt((i) => (i - 1 + Math.max(n, 1)) % Math.max(n, 1));
    };
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", key);
    return () => {
      document.body.style.overflow = was;
      window.removeEventListener("keydown", key);
    };
  }, [file, onClose, n]);
  if (!file || typeof document === "undefined") return null;
  const cur = list[Math.min(at, n - 1)] || file;
  // A big preview (~200 KB) instead of the original (often 2-3 MB); "Open original" has the full one
  const src = small(cur.href, 1600) || cur.preview;
  const arrow = "absolute top-1/2 z-[1] grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white ring-1 ring-white/20 backdrop-blur transition hover:bg-white/20";
  const stop = (e) => e.stopPropagation();

  return createPortal(
    <div className="fixed inset-0 z-[200] flex flex-col bg-black/90" onClick={onClose} role="dialog" aria-label={cur.name || "Image"}>
      <div className="flex shrink-0 items-center gap-3 px-4 py-3 text-white">
        <span className="min-w-0 flex-1 truncate text-sm">
          {cur.name}
          {n > 1 && <span className="ml-2 text-white/55">{at + 1} / {n}</span>}
        </span>
        {cur.href && (
          <a href={cur.href} target="_blank" rel="noreferrer" onClick={stop} className="rounded-full px-3 py-1.5 text-sm hover:bg-white/10">
            Open original
          </a>
        )}
        {cur.href && (
          <a
            href={`${cur.href}${cur.href.includes("?") ? "&" : "?"}download=${encodeURIComponent(cur.name || "image")}`}
            download={cur.name || true}
            onClick={stop}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-sm font-medium text-black hover:bg-white/85"
          >
            <Icon name="download" size={14} /> Download
          </a>
        )}
        <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/10" aria-label="Close">
          <Icon name="x" size={18} />
        </button>
      </div>
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center px-3 pb-4 md:px-20"
        onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          const dx = e.changedTouches[0].clientX - (touch.current ?? e.changedTouches[0].clientX);
          if (n > 1 && Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
          touch.current = null;
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- CRM file link / local preview */}
        <img key={src} src={src} alt={cur.name || ""} onClick={stop} className="block h-auto max-h-[calc(100svh-90px)] w-auto max-w-[calc(100vw-24px)] rounded-lg object-contain md:max-w-[calc(100vw-160px)]" />
        {n > 1 && (
          <>
            <button type="button" aria-label="Previous picture" onClick={(e) => (stop(e), go(-1))} className={`${arrow} left-3 md:left-6`}>
              <Icon name="back" size={18} />
            </button>
            <button type="button" aria-label="Next picture" onClick={(e) => (stop(e), go(1))} className={`${arrow} right-3 md:right-6`}>
              <Icon name="arrow" size={18} />
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
