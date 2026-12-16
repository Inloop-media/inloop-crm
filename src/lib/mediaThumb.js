// Browser-safe: turns a lasting file link (/api/media?…, see src/lib/media.js) into its small preview.
// Tiles and chat bubbles show this; the full file only loads when it's opened. Other links pass through.
const PIC = /\.(jpe?g|png|webp|gif|avif)$/i;

export function small(href, w = 480) {
  if (!href || !href.startsWith("/api/media?")) return href;
  const q = new URLSearchParams(href.slice(href.indexOf("?") + 1));
  if (!PIC.test(q.get("p") || "") || q.has("download")) return href;
  q.set("w", String(w));
  return `/api/media?${q}`;
}
