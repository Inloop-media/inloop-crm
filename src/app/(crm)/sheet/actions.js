"use server";
// Content Sheet: every edit made in the sheet grid. A brand tab's rows are that brand's calendar posts, so
// saving a cell saves the post (and a task made from it gets the new title). Free tabs keep their rows in
// sheet_rows until they're moved to a brand. Every calendar change is written to calendar_changes.

import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { pingLive } from "@/lib/live";
import { calendarLock } from "@/lib/calendar";
import { canEditCalendar, canDeleteCalendar } from "@/lib/permissions";
import { platformValue } from "@/lib/constants";
import { parseDay, parsePlatform, parseType } from "@/lib/sheetImport";
import { LIMITS, SHEET_KINDS, TEXT_FIELDS } from "@/lib/sheetColumns";

const isUuid = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ""));
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !Number.isNaN(Date.parse(v));
const str = (v, max = 4000) => String(v ?? "").trim().slice(0, max);
const NO_EDIT = "Only strategists and heads edit the calendar.";

function refresh() {
  pingLive("calendar");
  revalidatePath("/sheet");
  revalidatePath("/calendar");
}

/** Write to the change log; quietly skipped until migration 046 is run. */
async function log(rows) {
  if (!rows.length) return;
  await db().from("calendar_changes").insert(rows).then(() => {}, () => {});
}

/**
 * One cell's value → the stored value. field "extra:<Label>" is a sheet-only column.
 * month: the tab's month, so "12" or "12 Dec" in a Date cell lands in the right year/month.
 */
function clean(field, value, month) {
  const v = String(value ?? "").trim();
  if (field === "publish_on") {
    const day = isDay(v) ? v : parseDay(v, month);
    return isDay(day) ? day : null;
  }
  if (field === "kind") return SHEET_KINDS.includes(v) ? v : parseType(v);
  if (field === "platform") return platformValue(v.includes(",") ? v : parsePlatform(v) || "instagram");
  if (TEXT_FIELDS.includes(field)) return str(v, LIMITS[field]);
  if (field.startsWith("extra:")) return str(v, 4000);
  return undefined;
}

/** A row from the grid → a calendar post row (only the fields we know). */
function postFields(input, month) {
  const out = {};
  for (const [k, raw] of Object.entries(input || {})) {
    if (k === "extra") continue;
    const v = clean(k, raw, month);
    if (v !== undefined && v !== null) out[k] = v;
  }
  out.extra = (Array.isArray(input?.extra) ? input.extra : [])
    .map((x) => ({ label: str(x?.label, 80), value: str(x?.value, 4000) }))
    .filter((x) => x.label)
    .slice(0, 30);
  out.kind ||= "post";
  out.platform ||= "instagram";
  return out;
}

const setExtra = (extra, label, value) => {
  const list = (Array.isArray(extra) ? extra : []).filter((x) => x?.label);
  const i = list.findIndex((x) => x.label === label);
  if (i >= 0) list[i] = { label, value };
  else list.push({ label, value });
  return list;
};

async function lockedBrands(ids) {
  const out = new Set();
  for (const id of new Set(ids)) if ((await calendarLock(id)).locked) out.add(id);
  return out;
}

/**
 * Save a batch of edits on calendar posts (brand tabs and the All brands tab).
 * updates: [{ id, field, value }] · adds: [{ brand_id, ...fields }] · deletes: [id]
 */
export async function saveCalendarSheet(month, { updates = [], adds = [], deletes = [] } = {}) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: NO_EDIT };
  const errors = [];
  const changes = [];
  const now = new Date().toISOString();

  // the posts being touched, with their task (to keep the task title in step)
  const ids = [...new Set([...updates.map((u) => u.id), ...deletes].filter(isUuid))];
  const { data: posts } = ids.length ? await db().from("calendar_items").select("*").in("id", ids) : { data: [] };
  const byId = Object.fromEntries((posts || []).map((p) => [p.id, p]));
  const locked = await lockedBrands([...(posts || []).map((p) => p.brand_id), ...adds.map((a) => a.brand_id).filter(isUuid)]);
  const isLocked = (brandId) => locked.has(brandId);

  // edits — grouped per post so one post is written once
  const perPost = {};
  for (const u of updates.slice(0, 2000)) {
    const post = byId[u.id];
    if (!post || typeof u.field !== "string") continue;
    if (isLocked(post.brand_id)) {
      errors.push("A brand's calendar is locked — ask the creative strategists' team lead to unlock it.");
      continue;
    }
    const v = clean(u.field, u.value, month);
    if (v === undefined) continue;
    if (v === null) {
      errors.push(`"${u.value}" isn't a date we can read.`);
      continue;
    }
    if (u.field === "title" && !v) {
      errors.push("A post needs a content idea — delete the row instead.");
      continue;
    }
    const row = (perPost[post.id] ||= {});
    if (u.field.startsWith("extra:")) row.extra = setExtra(row.extra || post.extra, u.field.slice(6), v);
    else row[u.field] = v;
  }
  for (const [id, row] of Object.entries(perPost)) {
    const post = byId[id];
    const { error } = await db().from("calendar_items").update({ ...row, updated_at: now }).eq("id", id);
    if (error) {
      errors.push(error.message);
      continue;
    }
    for (const [field, after] of Object.entries(row)) changes.push({ item_id: id, brand_id: post.brand_id, member_id: me.id, action: "edit", field, before: post[field] ?? null, after });
    // a task made from this post follows its new title
    if (row.title && post.task_id) {
      const { data: task } = await db().from("tasks").select("id, title").eq("id", post.task_id).maybeSingle();
      if (task && task.title === post.title) await db().from("tasks").update({ title: row.title, updated_at: now }).eq("id", task.id);
    }
  }

  // new rows
  const fresh = [];
  for (const a of adds.slice(0, 400)) {
    if (!isUuid(a?.brand_id)) {
      errors.push("Pick a brand for the new row.");
      continue;
    }
    if (isLocked(a.brand_id)) {
      errors.push("A brand's calendar is locked.");
      continue;
    }
    const row = postFields(a, month);
    if (!row.title) continue; // a row only becomes a post once it has a content idea
    if (!row.publish_on) row.publish_on = `${month}-01`;
    fresh.push({ ...row, brand_id: a.brand_id, created_by: me.id });
  }
  if (fresh.length) {
    const { data, error } = await db().from("calendar_items").insert(fresh).select("id, brand_id");
    if (error) errors.push(error.message);
    else for (const [k, p] of (data || []).entries()) changes.push({ item_id: p.id, brand_id: p.brand_id, member_id: me.id, action: "add", after: fresh[k] });
  }

  // deletes — never a post that's already a task or posted
  if (deletes.length) {
    if (!canDeleteCalendar(me)) errors.push("Only admin and the creative strategists can delete posts.");
    else
      for (const id of deletes) {
        const post = byId[id];
        if (!post) continue;
        if (post.task_id || post.status !== "planned") {
          errors.push(`"${post.title}" is already a task or posted, so it stays.`);
          continue;
        }
        if (isLocked(post.brand_id)) continue;
        await db().from("calendar_items").delete().eq("id", id);
        changes.push({ item_id: id, brand_id: post.brand_id, member_id: me.id, action: "delete", before: post });
      }
  }

  await log(changes);
  if (changes.length) refresh();
  return { ok: !errors.length || changes.length > 0, error: [...new Set(errors)].join(" "), saved: changes.length };
}

/* ---------- free tabs ---------- */

const tabsMissing = (error) => /sheet_tabs|sheet_rows/.test(String(error?.message || ""));
const MIGRATE = "Free tabs need migration 046 — run it in Supabase first.";

export async function createSheetTab(name) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: NO_EDIT };
  const n = str(name, 60);
  if (!n) return { ok: false, error: "Give the tab a name." };
  const { data: last } = await db().from("sheet_tabs").select("position").order("position", { ascending: false }).limit(1);
  const { data, error } = await db().from("sheet_tabs").insert({ name: n, position: (last?.[0]?.position ?? 0) + 1, created_by: me.id }).select("id").single();
  if (error) return { ok: false, error: tabsMissing(error) ? MIGRATE : error.message };
  revalidatePath("/sheet");
  return { ok: true, id: data.id };
}

export async function renameSheetTab(id, name) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: NO_EDIT };
  const n = str(name, 60);
  if (!isUuid(id) || !n) return { ok: false, error: "Give the tab a name." };
  const { error } = await db().from("sheet_tabs").update({ name: n }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/sheet");
  return { ok: true };
}

/** Move a free tab one place left (-1) or right (+1) among the free tabs. */
export async function moveSheetTab(id, by) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: NO_EDIT };
  const { data: tabs } = await db().from("sheet_tabs").select("id, position").order("position").order("created_at");
  const list = tabs || [];
  const i = list.findIndex((t) => t.id === id);
  const j = i + (by < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= list.length) return { ok: true };
  [list[i], list[j]] = [list[j], list[i]];
  await Promise.all(list.map((t, k) => db().from("sheet_tabs").update({ position: k + 1 }).eq("id", t.id)));
  revalidatePath("/sheet");
  return { ok: true };
}

export async function deleteSheetTab(id) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: NO_EDIT };
  if (!isUuid(id)) return { ok: false, error: "Tab not found." };
  const { error } = await db().from("sheet_tabs").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/sheet");
  return { ok: true };
}

/** Edits on a free tab's rows. updates: [{ id, field, value }] · adds: [fields] · deletes: [id] */
export async function saveTabRows(tabId, month, { updates = [], adds = [], deletes = [] } = {}) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: NO_EDIT };
  if (!isUuid(tabId)) return { ok: false, error: "Tab not found." };
  const now = new Date().toISOString();
  const ids = [...new Set(updates.map((u) => u.id).filter(isUuid))];
  const { data: rows, error: readError } = ids.length ? await db().from("sheet_rows").select("id, data").eq("tab_id", tabId).in("id", ids) : { data: [] };
  if (readError) return { ok: false, error: tabsMissing(readError) ? MIGRATE : readError.message };
  const byId = Object.fromEntries((rows || []).map((r) => [r.id, { ...(r.data || {}) }]));
  for (const u of updates) {
    const d = byId[u.id];
    if (!d || typeof u.field !== "string") continue;
    const v = clean(u.field, u.value, month);
    if (v === undefined || v === null) continue;
    if (u.field.startsWith("extra:")) d.extra = setExtra(d.extra, u.field.slice(6), v);
    else d[u.field] = v;
  }
  for (const [id, data] of Object.entries(byId)) await db().from("sheet_rows").update({ data, updated_at: now }).eq("id", id);

  if (adds.length) {
    const { data: last } = await db().from("sheet_rows").select("position").eq("tab_id", tabId).order("position", { ascending: false }).limit(1);
    let pos = last?.[0]?.position ?? 0;
    const fresh = adds.slice(0, 400).map((a) => ({ tab_id: tabId, position: ++pos, data: postFields(a, month), created_by: me.id }));
    const { error } = await db().from("sheet_rows").insert(fresh);
    if (error) return { ok: false, error: tabsMissing(error) ? MIGRATE : error.message };
  }
  if (deletes.length) await db().from("sheet_rows").delete().eq("tab_id", tabId).in("id", deletes.filter(isUuid));
  revalidatePath("/sheet");
  return { ok: true };
}

/** Free-tab rows → a brand's calendar (they leave the tab). Rows without a content idea stay behind. */
export async function moveRowsToBrand(tabId, rowIds, brandId) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: NO_EDIT };
  if (!isUuid(tabId) || !isUuid(brandId)) return { ok: false, error: "Pick a brand." };
  if ((await calendarLock(brandId)).locked) return { ok: false, error: "That brand's calendar is locked." };
  const { data: rows } = await db().from("sheet_rows").select("id, data").eq("tab_id", tabId).in("id", (rowIds || []).filter(isUuid));
  const ready = (rows || []).filter((r) => str(r.data?.title) && isDay(r.data?.publish_on));
  if (!ready.length) return { ok: false, error: "The rows need a date and a content idea before they can go on the calendar." };
  const posts = ready.map((r) => ({ ...postFields(r.data), brand_id: brandId, created_by: me.id }));
  const { data, error } = await db().from("calendar_items").insert(posts).select("id");
  if (error) return { ok: false, error: error.message };
  await db().from("sheet_rows").delete().in("id", ready.map((r) => r.id));
  await log((data || []).map((p, k) => ({ item_id: p.id, brand_id: brandId, member_id: me.id, action: "move", after: posts[k] })));
  refresh();
  return { ok: true, moved: ready.length, left: (rows || []).length - ready.length };
}
