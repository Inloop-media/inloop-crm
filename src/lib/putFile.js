// Sends one picked file to storage with the upload link the server gave ({ path, token }). Every upload in the
// CRM goes through here. A dropped connection is tried again twice. Never throws: returns { error } like Supabase.
import { createClient } from "@/lib/supabase/browser";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function putFile({ path, token }, file, contentType) {
  let error = null;
  for (let i = 0; i < 3; i++) {
    if (i) await wait(i * 1500);
    try {
      ({ error } = await createClient().storage.from("lead-docs").uploadToSignedUrl(path, token, file, { contentType: contentType || file.type || undefined }));
    } catch (e) {
      error = e;
    }
    if (!error) return { error: null };
    // The earlier try did arrive, only its answer got lost
    if (i && /already exists|duplicate/i.test(error.message || "")) return { error: null };
    const status = Number(error.status || error.statusCode) || 0;
    if (status >= 400 && status < 500 && status !== 408 && status !== 429) break; // the server said no: trying again won't help
  }
  const m = String(error?.message || "");
  if (/maximum allowed size|too large/i.test(m)) return { error: { message: `"${file.name}" is over 50 MB. Share it as a Google Drive link instead.` } };
  if (/failed to fetch|load failed|network/i.test(m)) return { error: { message: `"${file.name}" didn't upload. Check the internet and try again.` } };
  return { error: { message: m || `"${file.name}" didn't upload. Try again.` } };
}
