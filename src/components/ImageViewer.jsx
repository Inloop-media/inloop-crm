"use client";
// A picture from a chat, full screen: the whole image fits the screen (never cropped or zoomed in), with
// its name, "Open original", "Download" and close. Rendered on <body> so the chat's own box can't squeeze it.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import Icon from "@/components/Icon";

/** `file`: { name, href?, preview? } or null. */
export default function ImageViewer({ file, onClose }) {
  useEffect(() => {
    if (!file) return;
    const key = (e) => e.key === "Escape" && onClose();
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", key);
    return () => {
      document.body.style.overflow = was;
      window.removeEventListener("keydown", key);
    };
  }, [file, onClose]);
  if (!file || typeof document === "undefined") return null;
  const src = file.href || file.preview;
  return createPortal(
    <div className="fixed inset-0 z-[200] flex flex-col bg-black/90" onClick={onClose} role="dialog" aria-label={file.name || "Image"}>
      <div className="flex shrink-0 items-center gap-3 px-4 py-3 text-white">
        <span className="min-w-0 flex-1 truncate text-sm">{file.name}</span>
        {file.href && (
          <a href={file.href} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="rounded-full px-3 py-1.5 text-sm hover:bg-white/10">
            Open original
          </a>
        )}
        {file.href && (
          <a
            href={`${file.href}${file.href.includes("?") ? "&" : "?"}download=${encodeURIComponent(file.name || "image")}`}
            download={file.name || true}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-sm font-medium text-black hover:bg-white/85"
          >
            <Icon name="download" size={14} /> Download
          </a>
        )}
        <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/10" aria-label="Close">
          <Icon name="x" size={18} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center px-3 pb-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL / local preview */}
        <img src={src} alt={file.name || ""} onClick={(e) => e.stopPropagation()} className="block h-auto max-h-[calc(100svh-90px)] w-auto max-w-[calc(100vw-24px)] rounded-lg object-contain" />
      </div>
    </div>,
    document.body,
  );
}
