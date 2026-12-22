import "server-only";
// The strategists' one Google Sheet for all brands (a tab per brand). It stays theirs: people — and AI — can
// write in it freely and nothing reaches the content calendar until the team lead reviews the changes and locks
// them in. The sheet is only ever read, through its "anyone with the link" share.
//   app_settings "content_sheet"       { link, at, by, added, changed, removed }  — the link and the last lock
//   app_settings "content_sheet_base"  { [brand id]: [{ id, f }] }               — each post as it was locked in
import readXlsxFile from "read-excel-file/node";
import { db } from "@/lib/supabase/server";
import { listBrands } from "@/lib/brands";
import { diffBrand, guessBrand, isCalendarTab, poolFrom, tabPosts } from "@/lib/sheetSync";

const SHEET = "content_sheet";
const BASE = "content_sheet_base";

async function load(key) {
  const { data, error } = await db().from("app_settings").select("value").eq("key", key).maybeSingle();
  if (error) throw new Error("Couldn't read the sheet settings. Try again.");
  return data?.value || null;
}
async function save(key, value) {
  const { error } = await db().from("app_settings").upsert({ key, value, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}
export const sheetState = () => load(SHEET);
export const saveSheetState = (value) => save(SHEET, value);
export const saveSheetBase = (value) => save(BASE, value);

/** The id in a Google Sheets link, or "". */
export function sheetId(link) {
  try {
    const url = new URL(String(link || "").trim());
    return (url.protocol === "https:" && url.hostname === "docs.google.com" && url.pathname.match(/^\/spreadsheets\/d\/([\w-]{20,})/)?.[1]) || "";
  } catch {
    return "";
  }
}

/** Every tab of the sheet: [{ sheet, data }]. */
async function readSheet(link) {
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId(link)}/export?format=xlsx`, { cache: "no-store", signal: AbortSignal.timeout(45_000) }).catch(() => null);
  if (!res?.ok || !/spreadsheetml|octet-stream/.test(res.headers.get("content-type") || ""))
    throw new Error('Couldn\'t open the sheet. In Google Sheets: Share → General access → "Anyone with the link" (Viewer), then try again.');
  const file = Buffer.from(await res.arrayBuffer());
  if (file.length > 15_000_000) throw new Error("The sheet has grown too big to read. Move old months to another file.");
  try {
    return await readXlsxFile(file);
  } catch {
    throw new Error("Couldn't read the sheet. Try again in a minute.");
  }
}

async function calendarPosts(brandIds, from) {
  const all = [];
  for (let at = 0; ; at += 1000) {
    const { data, error } = await db().from("calendar_items").select("*").in("brand_id", brandIds).gte("publish_on", from).order("id").range(at, at + 999);
    if (error) throw new Error("Couldn't read the calendar. Try again.");
    all.push(...data);
    if (data.length < 1000) return all;
  }
}

/**
 * The sheet as it is this minute against the calendar.
 * → { brands: [{ id, name, tab, changes, same, undated }], unknown: [tab names with no brand], base }
 */
export async function sheetPlan(link) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const [tabs, listed, base] = await Promise.all([readSheet(link), listBrands(), load(BASE)]);
  const active = listed.filter((b) => b.stage === "active");
  const unknown = [];
  const found = new Map(); // brand id → { tab, posts }
  for (const { sheet, data } of tabs) {
    if (!isCalendarTab(sheet, data)) continue;
    const id = guessBrand(sheet, active);
    if (!id) unknown.push(sheet.trim());
    else found.set(id, { tab: found.has(id) ? `${found.get(id).tab}, ${sheet.trim()}` : sheet.trim(), posts: [...(found.get(id)?.posts || []), ...tabPosts(data, today)] });
  }
  if (!found.size) throw new Error("No brand's calendar was found in that sheet. Each tab needs the brand's name, and Date and Content Idea columns.");
  const items = await calendarPosts([...found.keys()], poolFrom(today));
  const brands = [...found].map(([id, { tab, posts }]) => ({
    id,
    name: active.find((b) => b.id === id).name,
    tab,
    ...diffBrand({ posts, items: items.filter((i) => i.brand_id === id), base: base?.[id] || [], today }),
    known: new Set(items.filter((i) => i.brand_id === id).map((i) => i.id)),
  }));
  brands.sort((a, b) => a.name.localeCompare(b.name));
  return { brands, unknown, base: base || {} };
}
