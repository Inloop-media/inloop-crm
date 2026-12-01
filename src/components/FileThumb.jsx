"use client";

import { useCallback, useState } from "react";
import Icon from "@/components/Icon";

const isImg = (n) => /\.(jpe?g|png|webp|gif|heic|avif|psd|ai|pdf)$/i.test(n || "");
const isPlainImg = (n) => /\.(jpe?g|png|webp|gif|avif|heic)$/i.test(n || "");
const isVid = (n) => /\.(mp4|mov|webm|m4v)$/i.test(n || "");

/** A file's picture (Drive makes one for images, videos and PDFs), or its icon when there's none. */
export default function FileThumb({ f, className = "", fit = "object-cover", iconSize = 22, controls = false }) {
  const [broken, setBroken] = useState(false);
  // It can fail before the page is ready to notice, so onError never runs
  const failedEarly = useCallback((el) => {
    if (el?.complete && el.currentSrc && !el.naturalWidth) setBroken(true);
  }, []);
  const vid = isVid(f.name);
  if (f.thumb && !broken) {
    if (f.drive ? vid || isImg(f.name) : isPlainImg(f.name))
      return (
        <span className={`relative block ${className}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL, or the CRM's own file route */}
          <img ref={failedEarly} src={f.thumb} alt={f.name} loading="lazy" onError={() => setBroken(true)} className={`h-full w-full ${fit}`} />
          {vid && <span className="absolute inset-0 grid place-items-center text-[28px] text-white drop-shadow">▶</span>}
        </span>
      );
    if (vid && !f.drive) return <video src={f.thumb} className={`bg-black ${className} ${fit}`} controls={controls} muted={!controls} playsInline preload="metadata" onError={() => setBroken(true)} />;
  }
  return (
    <span className={`grid place-items-center text-muted ${className}`}>
      <Icon name={f.storage_path || f.drive ? "file" : "link"} size={iconSize} />
    </span>
  );
}
