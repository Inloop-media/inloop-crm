// Links to files in Supabase Storage that stay the same from one page load to the next.
//
// A signed storage link is different every time it's made, so the browser couldn't reuse what it already
// downloaded: every refresh (live updates, the chat poll) fetched every picture and video again, and that
// download traffic ("egress") is what the Supabase plan limits. These links point at /api/media, which
// checks the link's signature and sends the browser on to a signed storage link it may keep for a day.
// Pictures can ask for a small version (w=…): made once, kept in storage under thumbs/, reused after that.
import { createHmac } from "node:crypto";

const key = () => process.env.SUPABASE_SERVICE_ROLE_KEY || "";
export const mediaSig = (path) => createHmac("sha256", `media:${key()}`).update(path).digest("base64url").slice(0, 22);

export const IMAGE = /\.(jpe?g|png|webp|gif|avif)$/i;

/** A file's lasting link. w: width of a small preview (pictures only). */
export function mediaUrl(path, w) {
  if (!path) return "";
  const q = new URLSearchParams({ p: path, s: mediaSig(path) });
  if (w && IMAGE.test(path)) q.set("w", String(w));
  return `/api/media?${q}`;
}

/** { path: link } for a list of storage paths — what the old createSignedUrls blocks returned. */
export function mediaLinks(paths) {
  return Object.fromEntries([...new Set((paths || []).filter(Boolean))].map((p) => [p, mediaUrl(p)]));
}

/** A small preview for pictures (stored once), "" for anything else. */
export const thumbUrl = (path, w = 480) => (path && IMAGE.test(path) ? mediaUrl(path, w) : "");
