// Sends one picked file to storage with the upload link the server gave ({ path, token }). Every upload in the
// CRM goes through here. A dropped connection is tried again. Never throws: returns { error } like Supabase.
// onProgress(percent) is called while a big file goes up.
import { createClient } from "@/lib/supabase/browser";
import { MAX_FILE_MB } from "@/lib/fileLimit";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const BUCKET = "lead-docs";
const CHUNK = 6 * 1024 * 1024; // Supabase takes exactly this much at a time
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const refused = (status) => status >= 400 && status < 500 && ![408, 409, 423, 429].includes(status);

/** Big files go up in 6 MB pieces (TUS), so a dropped connection carries on from the last piece. */
async function putBig({ path, token }, file, type, onProgress) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/^(https:\/\/[\w-]+)\.supabase\.co\/?$/, "$1.storage.supabase.co");
  const headers = { "Tus-Resumable": "1.0.0", "x-signature": token, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
  const fail = async (r) => Object.assign(new Error((await r.text().catch(() => "")) || `Upload failed (${r.status})`), { status: r.status });
  // Runs one step, again after a pause when the connection or the server drops it
  const again = async (step) => {
    for (let i = 0; ; i++) {
      try {
        return await step(i);
      } catch (e) {
        if (refused(e.status) || i >= 5) throw e;
        await wait(Math.min(1500 * 2 ** i, 15000));
      }
    }
  };
  const url = await again(async () => {
    const meta = { bucketName: BUCKET, objectName: path, contentType: type || "application/octet-stream", cacheControl: "3600" };
    const r = await fetch(`${base}/storage/v1/upload/resumable/sign`, {
      method: "POST",
      headers: { ...headers, "Upload-Length": String(file.size), "Upload-Metadata": Object.entries(meta).map(([k, v]) => `${k} ${b64(v)}`).join(",") },
    });
    if (!r.ok) throw await fail(r);
    return new URL(r.headers.get("Location"), r.url).href;
  });
  let at = 0;
  while (at < file.size) {
    at = await again(async (tries) => {
      if (tries) {
        // How much of it did arrive?
        const h = await fetch(url, { method: "HEAD", headers });
        if (!h.ok) throw await fail(h);
        at = Number(h.headers.get("Upload-Offset")) || 0;
        if (at >= file.size) return at;
      }
      const r = await fetch(url, { method: "PATCH", headers: { ...headers, "Upload-Offset": String(at), "Content-Type": "application/offset+octet-stream" }, body: file.slice(at, at + CHUNK) });
      if (!r.ok) throw await fail(r);
      return Number(r.headers.get("Upload-Offset")) || Math.min(at + CHUNK, file.size);
    });
    onProgress?.(Math.min(100, Math.round((at / file.size) * 100)));
  }
}

async function putSmall({ path, token }, file, type) {
  let error = null;
  for (let i = 0; i < 3; i++) {
    if (i) await wait(i * 1500);
    try {
      ({ error } = await createClient().storage.from(BUCKET).uploadToSignedUrl(path, token, file, { contentType: type }));
    } catch (e) {
      error = e;
    }
    if (!error) return;
    // The earlier try did arrive, only its answer got lost
    if (i && /already exists|duplicate/i.test(error.message || "")) return;
    if (refused(Number(error.status || error.statusCode) || 0)) break; // the server said no: trying again won't help
  }
  throw error;
}

export async function putFile(link, file, contentType, onProgress) {
  const type = contentType || file.type || undefined;
  try {
    await (file.size > CHUNK ? putBig(link, file, type, onProgress) : putSmall(link, file, type));
    return { error: null };
  } catch (error) {
    const m = String(error?.message || "");
    if (error?.status === 413 || /maximum (allowed )?size|too large/i.test(m)) return { error: { message: `"${file.name}" is too big (the limit is ${MAX_FILE_MB} MB). Share it as a Google Drive link instead.` } };
    if (/failed to fetch|load failed|network/i.test(m)) return { error: { message: `"${file.name}" didn't upload. Check the internet and try again.` } };
    return { error: { message: m.length < 160 && m ? m : `"${file.name}" didn't upload. Try again.` } };
  }
}
