// Sends the browser on to a file in storage (see src/lib/media.js). Signed-in people only: the proxy turns
// everyone else away before this runs. The link's signature proves the CRM handed it out.
import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/supabase/server";
import { IMAGE, mediaSig } from "@/lib/media";

export const runtime = "nodejs";

const BUCKET = "lead-docs";
const DAY = 24 * 3600;
const WIDTHS = [240, 480, 900, 1600];

const go = (url) => new Response(null, { status: 302, headers: { Location: url, "Cache-Control": `private, max-age=${DAY - 3600}` } });
const sign = (path, opts) => db().storage.from(BUCKET).createSignedUrl(path, DAY, opts);

/** The small version of a picture: reuse the stored one, or make it once (one download of the original). */
async function thumb(path, w) {
  const small = `thumbs/${w}/${path.replace(/\.[^.]+$/, "")}.webp`;
  const have = await sign(small);
  if (have.data?.signedUrl) return have.data.signedUrl;
  const { data: blob, error } = await db().storage.from(BUCKET).download(path);
  if (error || !blob) return null;
  const sharp = (await import("sharp")).default;
  const out = await sharp(Buffer.from(await blob.arrayBuffer()), { animated: false }).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: 74 }).toBuffer();
  const up = await db().storage.from(BUCKET).upload(small, out, { contentType: "image/webp", upsert: true, cacheControl: String(30 * DAY) });
  if (up.error) return null;
  return (await sign(small)).data?.signedUrl || null;
}

export async function GET(request) {
  const q = new URL(request.url).searchParams;
  const path = q.get("p") || "";
  const s = Buffer.from(q.get("s") || "");
  const want = Buffer.from(mediaSig(path));
  if (!path || s.length !== want.length || !timingSafeEqual(s, want)) return new Response("Not found", { status: 404 });

  const w = Number(q.get("w"));
  if (WIDTHS.includes(w) && IMAGE.test(path)) {
    const url = await thumb(path, w).catch(() => null);
    if (url) return go(url);
    // couldn't make a small one: fall back to the full picture
  }
  const download = q.get("download");
  const { data, error } = await sign(path, download ? { download: download === "1" ? true : download } : undefined);
  if (error || !data?.signedUrl) return new Response("Not found", { status: 404 });
  return go(data.signedUrl);
}
