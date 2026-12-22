"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { brandFolders, driveConnection, postFolders } from "@/lib/drive";
import { pingLive } from "@/lib/live";
import { requireMember } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { getBrand } from "@/lib/brands";
import { logTask, notifyTask, taskAudience, TASK_FIELDS } from "@/lib/tasks";
import { createTask } from "@/app/(crm)/tasks/actions";
import { PLAN_KINDS, TASK_KINDS, platformValue } from "@/lib/constants";
import { canDeleteCalendar, canEditCalendar, canLockCalendar, canSetPlan, canAssignTasks } from "@/lib/permissions";
import { syncPosting } from "@/lib/posting";
import { calendarLock, monthLabel, monthStart, shiftMonth, validMonth } from "@/lib/calendar";
import { calendarReviewers, monthReview, reviewBlock } from "@/lib/calendarReview";
import { DATE_KINDS } from "@/lib/brandDates";
import { pushTo } from "@/lib/push";
import { saveSheetBase, saveSheetState, sheetId, sheetPlan, sheetState } from "@/lib/contentSheet";
import { FIELD_LABEL, patchOf } from "@/lib/sheetSync";

const str = (v, max = 4000) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const isUuid = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ""));
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !Number.isNaN(Date.parse(v));

const LOCKED = "This calendar is locked. Ask the creative strategists' team lead to unlock it.";
/** Error message when the brand's calendar is locked, else "". */
async function lockedError(brandId) {
  return (await calendarLock(brandId)).locked ? LOCKED : "";
}

/** Team lead (creative strategists) / admin: lock the calendar when the work is done, unlock to work on it. */
export async function setCalendarLock(brandId, locked) {
  const me = await requireMember();
  if (!canLockCalendar(me)) return { ok: false, error: "Only the creative strategists' team lead can lock or unlock the calendar." };
  if (!isUuid(brandId)) return { ok: false, error: "Brand not found." };
  const { error } = await db()
    .from("brands")
    .update(locked ? { calendar_unlocked_at: null, calendar_unlocked_by: null } : { calendar_unlocked_at: new Date().toISOString(), calendar_unlocked_by: me.id })
    .eq("id", brandId);
  if (error) return { ok: false, error: /calendar_unlocked/.test(error.message) ? "Calendar lock needs migration 023 — run it in Supabase first." : error.message };
  refresh(brandId);
  return { ok: true };
}

function refresh(brandId) {
  pingLive("calendar");
  revalidatePath("/calendar");
  revalidatePath(`/brands/${brandId}`);
  revalidatePath("/client");
}

/** The written brief fields (migration 016), cleaned. */
function briefFields(input) {
  const refs = (Array.isArray(input.refs) ? input.refs : String(input.refs || "").split(/\n+/))
    .map((r) => str(r, 500))
    .filter(Boolean)
    .slice(0, 20);
  return {
    creative_brief: str(input.creative_brief, 4000),
    creative_direction: str(input.creative_direction, 4000),
    caption_direction: str(input.caption_direction, 2000),
    cta_objective: str(input.cta_objective, 500),
    refs,
    // Sheet columns with no field of their own: [{ label, value }] in the sheet's order
    extra: (Array.isArray(input.extra) ? input.extra : [])
      .map((x) => ({ label: str(x?.label, 80), value: str(x?.value, 4000) }))
      .filter((x) => x.label)
      .slice(0, 30),
  };
}
const BRIEF_KEYS = ["creative_brief", "creative_direction", "caption_direction", "cta_objective", "refs", "extra"];
const isMissingColumn = (error) => BRIEF_KEYS.some((k) => String(error?.message || "").includes(k));
/** The row without the migration-016 fields, for databases that don't have them yet. */
const basic = (row) => Object.fromEntries(Object.entries(row).filter(([k]) => !BRIEF_KEYS.includes(k)));
/** Retry without just the column the database is missing: `extra` (034) or the 016 fields. */
const strip = (row, error) => (/extra/.test(String(error?.message || "")) ? Object.fromEntries(Object.entries(row).filter(([k]) => k !== "extra")) : basic(row));
const friendly = (error) =>
  /extra/.test(error.message)
    ? "The sheet's extra columns need migration 034 — ask the admin to run it in Supabase."
    : /creative_brief|creative_direction|caption_direction|cta_objective|refs/.test(error.message)
      ? "The new calendar fields need migration 016 — ask the admin to run it in Supabase."
      : error.message;

async function loadItem(id) {
  if (!isUuid(id)) return null;
  const { data } = await db().from("calendar_items").select("*").eq("id", id).maybeSingle();
  return data;
}

/** Create (no id) or update a calendar item. */
export async function saveCalendarItem(input) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: "Only strategists and heads edit the calendar." };
  const row = {
    title: str(input.title, 200),
    caption: str(input.caption, 6000),
    notes: str(input.notes, 4000),
    ...briefFields(input),
    kind: TASK_KINDS.some((k) => k.id === input.kind) ? input.kind : "post",
    platform: platformValue(input.platform),
    updated_at: new Date().toISOString(),
  };
  if (!row.title) return { ok: false, error: "Write the content idea." };
  if (!isDay(input.publish_on)) return { ok: false, error: "Pick the date it goes out." };
  row.publish_on = input.publish_on;

  if (input.id) {
    const item = await loadItem(input.id);
    if (!item) return { ok: false, error: "Not found." };
    const locked = await lockedError(item.brand_id);
    if (locked) return { ok: false, error: locked };
    let { error } = await db().from("calendar_items").update(row).eq("id", item.id);
    if (error && isMissingColumn(error)) ({ error } = await db().from("calendar_items").update(strip(row, error)).eq("id", item.id));
    if (error) return { ok: false, error: friendly(error) };
    // The task (and posting task) made from this post follow it
    await syncLinked(me, item, { ...item, ...row });
    if (row.notes !== (item.notes || "")) await notesChanged(me, item);
    refresh(item.brand_id);
    return { ok: true, id: item.id };
  }
  const brand = await getBrand(input.brand_id);
  if (brand) {
    const locked = await lockedError(brand.id);
    if (locked) return { ok: false, error: locked };
  }
  if (!brand) return { ok: false, error: "Pick a brand." };
  const insert = (r) =>
    db()
      .from("calendar_items")
      .insert({ ...r, brand_id: brand.id, created_by: me.id })
      .select("id")
      .single();
  let { data, error } = await insert(row);
  if (error && isMissingColumn(error)) ({ data, error } = await insert(strip(row, error)));
  if (error) return { ok: false, error: friendly(error) };
  refresh(brand.id);
  return { ok: true, id: data.id };
}

/** A post's notes changed after it was given out: it's on the task's history and the person doing it is told. */
async function notesChanged(me, item) {
  if (!item.task_id) return;
  const { data: task } = await db().from("tasks").select("id, title, kind, status, assignee_id, brand:brands(name)").eq("id", item.task_id).maybeSingle();
  if (!task) return;
  await logTask(task.id, me.id, "edited", { fields: ["notes"] });
  revalidatePath(`/tasks/${task.id}`);
  if (task.status !== "done" && task.assignee_id && task.assignee_id !== me.id) after(() => notifyTask([task.assignee_id], task, "📝 Notes updated", `${me.name.split(" ")[0]} changed the notes — tap to read them.`));
}

/** Only the notes of a post. Works while the calendar is locked — notes don't change the plan. */
export async function saveCalendarNotes(id, notes) {
  const me = await requireMember();
  if (!canEditCalendar(me) && !canAssignTasks(me)) return { ok: false, error: "You can't write notes here." };
  const item = await loadItem(id);
  if (!item) return { ok: false, error: "Not found." };
  const text = str(notes, 4000);
  if (text === (item.notes || "")) return { ok: true };
  const { error } = await db().from("calendar_items").update({ notes: text, updated_at: new Date().toISOString() }).eq("id", item.id);
  if (error) return { ok: false, error: error.message };
  await notesChanged(me, item);
  refresh(item.brand_id);
  return { ok: true };
}

/** Drag to another day. */
export async function moveCalendarItem(id, day) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: "You can't edit the calendar." };
  if (!isDay(day)) return { ok: false, error: "Bad date." };
  const item = await loadItem(id);
  if (!item) return { ok: false, error: "Not found." };
  const locked = await lockedError(item.brand_id);
  if (locked) return { ok: false, error: locked };
  if (day === item.publish_on) return { ok: true };
  const { error } = await db().from("calendar_items").update({ publish_on: day, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  await syncLinked(me, item, { ...item, publish_on: day });
  refresh(item.brand_id);
  return { ok: true };
}

// Posting is marked by the Social Media team from the post kit (tasks/actions.js markPosted) — no manual toggle here.

export async function deleteCalendarItem(id) {
  const me = await requireMember();
  if (!canDeleteCalendar(me)) return { ok: false, error: "Only admin and the creative strategists can delete posts." };
  const item = await loadItem(id);
  if (!item) return { ok: false, error: "Not found." };
  const locked = await lockedError(item.brand_id);
  if (locked) return { ok: false, error: locked };
  await db().from("calendar_items").delete().eq("id", id);
  refresh(item.brand_id);
  return { ok: true };
}

/** Admin / creative strategists: delete every post of a brand in one month that isn't a task yet. Posts already given as tasks stay. */
export async function clearCalendarMonth(brandId, month) {
  const me = await requireMember();
  if (!canDeleteCalendar(me)) return { ok: false, error: "Only admin and the creative strategists can delete posts." };
  const m = validMonth(month);
  if (m !== month) return { ok: false, error: "Pick a month." };
  const locked = await lockedError(brandId);
  if (locked) return { ok: false, error: locked };
  const { error, count } = await db()
    .from("calendar_items")
    .delete({ count: "exact" })
    .eq("brand_id", brandId)
    .gte("publish_on", monthStart(m))
    .lt("publish_on", monthStart(shiftMonth(m, 1)))
    // Posts already given as tasks stay, so the task keeps its place (and its status) on the calendar
    .is("task_id", null);
  if (error) return { ok: false, error: error.message };
  refresh(brandId);
  return { ok: true, deleted: count || 0 };
}

/** The part of a task's brief that comes from its calendar post (after what the head typed while assigning). */
function calendarBlocks(item, typedRefs = []) {
  const refs = [...new Set([...typedRefs, ...(item.refs || [])])];
  return [
    // The sheet's own columns (Content Pillar, Hook…) first, as they were in the sheet
    ...(Array.isArray(item.extra) ? item.extra : []).filter((x) => x?.value).map((x) => `${x.label}: ${x.value}`),
    item.creative_brief && `Creative brief:\n${item.creative_brief}`,
    item.creative_direction && `Creative direction:\n${item.creative_direction}`,
    item.caption_direction && `Caption direction:\n${item.caption_direction}`,
    item.caption && `Content copy:\n${item.caption}`,
    item.cta_objective && `CTA objective: ${item.cta_objective}`,
    refs.length && `References:\n${refs.join("\n")}`,
    `Goes out: ${item.publish_on}`,
  ].filter(Boolean);
}

/**
 * The task's brief with the calendar part rewritten from the post as it is now. If someone edited that part
 * of the brief by hand it's kept as they wrote it, and only the "Goes out" date is changed.
 */
function resyncBrief(brief, before, now) {
  const text = String(brief || "");
  if (!/(^|\n)Goes out: \d{4}-\d{2}-\d{2}/.test(text)) return text;
  const refsLine = text.match(/(?:^|\n\n)References:\n([\s\S]*?)(?=\n\nGoes out: |$)/);
  const typedRefs = refsLine ? refsLine[1].split("\n").map((r) => r.trim()).filter((r) => r && !(before.refs || []).includes(r)) : [];
  const oldTail = calendarBlocks(before, typedRefs).join("\n\n");
  if (text === oldTail || text.endsWith(`\n\n${oldTail}`)) return text.slice(0, text.length - oldTail.length) + calendarBlocks(now, typedRefs).join("\n\n");
  return text.replace(/(^|\n)Goes out: \d{4}-\d{2}-\d{2}/, `$1Goes out: ${now.publish_on}`);
}

const DAY_MS = 86400000;
const shortDay = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short" });

/**
 * A post that was already given as a task changed on the calendar (edited, or dragged to another day):
 * the whole flow follows it. Its design / video task gets the new title, type and brief, and its due date
 * moves by as many days as the post moved (unless it's already approved). Its posting task (if made) gets
 * the new date and caption. The people doing them are told.
 */
async function syncLinked(me, before, now) {
  const moved = before.publish_on !== now.publish_on;
  if (now.task_id) {
    const { data: task } = await db().from("tasks").select(TASK_FIELDS).eq("id", now.task_id).maybeSingle();
    if (task) {
      const changes = {};
      if (now.title !== before.title && now.title.slice(0, 160) !== task.title) changes.title = now.title.slice(0, 160);
      if (now.kind !== before.kind && now.kind !== task.kind) changes.kind = now.kind;
      const brief = resyncBrief(task.brief, before, now);
      if (brief !== (task.brief || "")) changes.brief = brief;
      if (moved && task.due_at && task.status !== "done") {
        const days = Math.round((Date.parse(now.publish_on) - Date.parse(before.publish_on)) / DAY_MS);
        changes.due_at = new Date(Date.parse(task.due_at) + days * DAY_MS).toISOString();
        changes.due_soon_notified_at = null;
        changes.overdue_notified_at = null;
      }
      let error = null;
      if (Object.keys(changes).length) ({ error } = await db().from("tasks").update(changes).eq("id", task.id));
      if (error && changes.kind) {
        delete changes.kind; // a type tasks don't take
        ({ error } = await db().from("tasks").update(changes).eq("id", task.id));
      }
      if (!error && Object.keys(changes).length) {
        const fields = Object.keys(changes).filter((k) => !k.endsWith("_notified_at"));
        await logTask(task.id, me.id, "edited", { fields });
        revalidatePath(`/tasks/${task.id}`);
        if (task.status !== "done" && task.assignee_id && task.assignee_id !== me.id) {
          const first = me.name.split(" ")[0];
          const due = changes.due_at ? ` — now due ${new Date(changes.due_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : "";
          after(() =>
            notifyTask(
              [task.assignee_id],
              { ...task, ...changes },
              moved ? "📅 Post date changed" : "✏️ Task updated",
              moved ? `${first} moved the post to ${shortDay(now.publish_on)}${due}` : `${first} changed the post on the calendar — tap to see the brief.`,
            ),
          );
        }
      }
    }
  }
  after(() => syncPosting(now, me, moved));
  // The post's own task and its posting task, if it has them
  pingLive("tasks", async () => {
    const { data, error } = await db().from("tasks").select("id, assignee_id, assigned_by, for_task_id, status").or(`post_item_id.eq.${now.id}${now.task_id ? `,id.eq.${now.task_id}` : ""}`);
    return error ? null : taskAudience(...data);
  });
  revalidatePath("/tasks");
}

/** Head: turn a calendar item into a task for someone (the task's brief is the written brief; the notes show on the task by themselves). */
export async function assignCalendarItem(id, { assignee_id, due_at, brief, references = [], priority, folders = [] }) {
  const me = await requireMember();
  if (!canAssignTasks(me)) return { ok: false, error: "Only execution heads and admins assign tasks." };
  const item = await loadItem(id);
  if (!item) return { ok: false, error: "Not found." };
  if (item.task_id) return { ok: false, error: "This one already has a task." };
  // The month's calendar has to be approved first (admins can still assign)
  const blocked = await reviewBlock(me, item.brand_id, String(item.publish_on).slice(0, 7));
  if (blocked) return { ok: false, error: blocked };
  // What was typed while assigning comes first, then everything planned on the calendar
  const typed = (Array.isArray(references) ? references : []).map((r) => str(r, 500)).filter(Boolean).slice(0, 20);
  const text = [String(brief ?? "").trim(), ...calendarBlocks(item, typed)].filter(Boolean).join("\n\n");
  const res = await createTask(item.brand_id, { title: item.title, kind: item.kind, assignee_id, due_at, brief: text, priority });
  if (!res.ok) return res;
  await db().from("calendar_items").update({ task_id: res.id, updated_at: new Date().toISOString() }).eq("id", id);
  // Its own Drive folder (…/Reels/Reel 3 – Meet Rose, with Raw + Edited) + any extra folders picked.
  // Made before returning, so a Production request right after finds the Raw folder.
  try {
    if ((await driveConnection())?.root_id) {
      const brand = await getBrand(item.brand_id);
      const own = await postFolders(brand, item, me.id);
      const known = new Map((await brandFolders(item.brand_id)).map((f) => [f.drive_id, f.path]));
      const extra = (Array.isArray(folders) ? folders : [])
        .filter((f) => known.has(f?.drive_id) && !own.some((o) => o.drive_id === f.drive_id))
        .slice(0, 20)
        .map((f) => ({ drive_id: f.drive_id, path: known.get(f.drive_id), note: str(f.note, 300) }));
      await db()
        .from("task_folders")
        .insert([...own, ...extra].map((f, i) => ({ task_id: res.id, drive_id: f.drive_id, path: f.path, note: f.note || "", sort: i })));
    }
  } catch (err) {
    console.error("Drive folders for the post failed:", err.message);
  }
  refresh(item.brand_id);
  return { ok: true, taskId: res.id };
}

/** Head: what the brand gets this month. */
export async function savePlan(brandId, month, targets, notes = "") {
  const me = await requireMember();
  if (!canSetPlan(me)) return { ok: false, error: "Only an admin can change the deliverables." };
  const brand = await getBrand(brandId);
  if (!brand) return { ok: false, error: "Brand not found." };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month))) return { ok: false, error: "Bad month." };
  const clean = {};
  for (const k of PLAN_KINDS) {
    const n = Math.max(0, Math.min(200, Math.round(Number(targets?.[k]) || 0)));
    if (n) clean[k] = n;
  }
  const { error } = await db()
    .from("brand_plans")
    .upsert({ brand_id: brand.id, month: `${month}-01`, targets: clean, notes: str(notes, 2000), updated_by: me.id, updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: error.message };
  refresh(brand.id);
  return { ok: true };
}

/* ------------------------------ Sheet import ------------------------------ */

/**
 * Read a Google Sheet the team shared by link ("Anyone with the link can view"), as CSV text.
 * Only docs.google.com spreadsheet links are fetched.
 */
export async function fetchSheetCsv(link) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: "Only strategists and heads edit the calendar." };
  let url;
  try {
    url = new URL(String(link || "").trim());
  } catch {
    return { ok: false, error: "Paste the Google Sheet link." };
  }
  const id = url.hostname === "docs.google.com" && url.pathname.match(/^\/spreadsheets\/d\/([\w-]{20,})/)?.[1];
  if (!id) return { ok: false, error: "That isn't a Google Sheets link (it should start with docs.google.com/spreadsheets)." };
  const gid = url.searchParams.get("gid") || url.hash.match(/gid=(\d+)/)?.[1] || "0";
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`, { redirect: "follow", cache: "no-store" }).catch(() => null);
  const type = res?.headers.get("content-type") || "";
  if (!res || !res.ok || !/text\/csv|text\/plain|application\/octet-stream/.test(type)) {
    return {
      ok: false,
      error: 'Couldn\'t open the sheet. In Google Sheets click Share → General access → "Anyone with the link" (Viewer), then try again — or download it as .xlsx / .csv and upload the file.',
    };
  }
  const text = await res.text();
  if (text.length > 3_000_000) return { ok: false, error: "That sheet is too big — upload one month at a time." };
  return { ok: true, text };
}

/**
 * Save posts read from a sheet into one brand's calendar.
 * replace: first remove this month's posts that aren't assigned or posted yet (so re-importing an updated sheet doesn't duplicate).
 */
export async function importCalendarItems(brandId, month, items, { replace = false } = {}) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: "Only strategists and heads edit the calendar." };
  const brand = await getBrand(brandId);
  if (!brand) return { ok: false, error: "Brand not found." };
  const locked = await lockedError(brand.id);
  if (locked) return { ok: false, error: locked };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month))) return { ok: false, error: "Bad month." };
  const rows = (Array.isArray(items) ? items : [])
    .slice(0, 400)
    .map((input) => ({
      brand_id: brand.id,
      created_by: me.id,
      publish_on: input.publish_on,
      title: str(input.title, 200),
      caption: str(input.caption, 6000),
      notes: str(input.notes, 4000),
      kind: TASK_KINDS.some((k) => k.id === input.kind) ? input.kind : "post",
      platform: platformValue(input.platform),
      ...briefFields(input),
    }))
    .filter((r) => r.title && isDay(r.publish_on));
  if (!rows.length) return { ok: false, error: "No posts to import." };
  // one timestamp for the whole import, so "Undo import" can find exactly these posts later
  const stamp = new Date().toISOString();
  for (const r of rows) r.created_at = stamp;

  let removed = [];
  if (replace) {
    const next = (() => {
      const [y, m] = month.split("-").map(Number);
      return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
    })();
    const gone = db().from("calendar_items").select("*").eq("brand_id", brand.id).gte("publish_on", `${month}-01`).lt("publish_on", next).is("task_id", null).eq("status", "planned");
    removed = (await gone).data || []; // kept so an immediate undo can put them back
    await db().from("calendar_items").delete().eq("brand_id", brand.id).gte("publish_on", `${month}-01`).lt("publish_on", next).is("task_id", null).eq("status", "planned");
  }
  let { error } = await db().from("calendar_items").insert(rows);
  if (error && isMissingColumn(error))
    ({ error } = await db()
      .from("calendar_items")
      .insert(rows.map((r) => strip(r, error))));
  if (error) return { ok: false, error: friendly(error) };
  refresh(brand.id);
  return { ok: true, count: rows.length, at: stamp, removed };
}

const UNDO_DAYS = 7;

/** The brand's latest sheet import (posts saved together in one go) from the last week, for "Undo import". */
export async function lastCalendarImport(brandId) {
  const me = await requireMember();
  if (!canEditCalendar(me) || !isUuid(brandId)) return null;
  const since = new Date(Date.now() - UNDO_DAYS * 864e5).toISOString();
  const { data } = await db().from("calendar_items").select("created_at, created_by, task_id, status").eq("brand_id", brandId).gte("created_at", since).order("created_at", { ascending: false });
  const groups = new Map();
  for (const r of data || []) groups.set(r.created_at, [...(groups.get(r.created_at) || []), r]);
  const [at, rows] = [...groups].find(([, g]) => g.length >= 2) || []; // a single post is a hand-added one, not an import
  if (!at) return null;
  const undoable = rows.filter((r) => !r.task_id && r.status === "planned").length;
  if (!undoable) return null;
  const { data: by } = await db().from("members").select("name").eq("id", rows[0].created_by).maybeSingle();
  return { at, count: rows.length, undoable, by: by?.name || "" };
}

/**
 * Undo a sheet import: removes the posts it added that nobody has made into a task or posted yet.
 * `restore` = the posts that import replaced (only passed right after importing), put back as they were.
 */
export async function undoCalendarImport(brandId, at, restore = []) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: "Only strategists and heads edit the calendar." };
  if (!isUuid(brandId) || Number.isNaN(Date.parse(at))) return { ok: false, error: "Import not found." };
  const locked = await lockedError(brandId);
  if (locked) return { ok: false, error: locked };
  const { error, count } = await db().from("calendar_items").delete({ count: "exact" }).eq("brand_id", brandId).eq("created_at", at).is("task_id", null).eq("status", "planned");
  if (error) return { ok: false, error: error.message };
  const back = (Array.isArray(restore) ? restore : [])
    .filter((r) => r && r.brand_id === brandId && isUuid(r.id) && !r.task_id && r.status === "planned")
    .slice(0, 400)
    .map(({ task, ...r }) => (void task, r)); // drop any joined fields
  if (back.length) await db().from("calendar_items").upsert(back, { onConflict: "id" });
  refresh(brandId);
  return { ok: true, removed: count || 0, restored: back.length };
}

/**
 * A newly onboarded brand's content calendar: the creative strategists' team lead (or manager / admin) picks it
 * up — `assigneeId` empty = "I'll make it", else it goes to that strategist as a task (no due date: each week is
 * planned the week before it goes out).
 */
export async function pickCalendar(brandId, assigneeId = "") {
  const me = await requireMember();
  if (!canLockCalendar(me)) return { ok: false, error: "Only the creative strategists' team lead or manager picks this up." };
  const brand = await getBrand(brandId);
  if (!brand) return { ok: false, error: "Brand not found." };
  const { strategyPeople } = await import("@/lib/calendarPick");
  const { members } = await strategyPeople();
  const to = assigneeId && assigneeId !== me.id ? members.find((m) => m.id === assigneeId) : null;
  if (assigneeId && assigneeId !== me.id && !to) return { ok: false, error: "Pick someone from the creative strategists." };
  const owner = to ? to.id : me.id;

  const { data: taken, error } = await db()
    .from("brands")
    .update({ calendar_owner_id: owner, calendar_pick_open: false, updated_at: new Date().toISOString() })
    .eq("id", brand.id)
    .eq("calendar_pick_open", true)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: /calendar_/.test(error.message) ? "Run migration 039_calendar_pick.sql in Supabase first." : error.message };
  if (!taken) return { ok: false, error: "Someone already picked this up." };

  if (to) {
    const { TASK_FIELDS, logTask, notifyTask } = await import("@/lib/tasks");
    const row = {
      brand_id: brand.id,
      title: `Make content calendar — ${brand.name}`,
      kind: "calendar",
      brief: `Plan ${brand.name}'s content calendar on the Calendar page. Plan each week's posts a week before they go out.`,
      assignee_id: to.id,
      assigned_by: me.id,
      due_at: null,
      priority: "medium",
    };
    const { data: task, error: e } = await db().from("tasks").insert(row).select(TASK_FIELDS).single();
    if (e) {
      await db().from("brands").update({ calendar_owner_id: null, calendar_pick_open: true }).eq("id", brand.id);
      return { ok: false, error: /kind_check/.test(e.message) ? "Run migration 039_calendar_pick.sql in Supabase first." : e.message };
    }
    await logTask(task.id, me.id, "created", { to: to.name });
    await notifyTask([to.id], task, "New task assigned");
    pingLive("tasks", () => taskAudience(task));
    revalidatePath("/tasks");
  }
  revalidatePath("/");
  return { ok: true, mine: !to };
}

/* ---------------------------- Monthly review (migration 044) ---------------------------- */

const NEED_044 = "Calendar review needs migration 044 — ask the admin to run it in Supabase.";
const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ""));

/** Strategist: send this brand's month to a reviewer (e.g. the creative strategists' team lead). */
export async function sendCalendarForReview(brandId, month, reviewerId) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: "Only the people who plan the calendar can send it for review." };
  if (!isUuid(brandId) || !isMonth(month)) return { ok: false, error: "Invalid request." };
  const reviewers = await calendarReviewers();
  const reviewer = reviewers.find((r) => r.id === reviewerId);
  if (!reviewer) return { ok: false, error: "Pick who reviews it." };
  const { count } = await db().from("calendar_items").select("id", { count: "exact", head: true }).eq("brand_id", brandId).gte("publish_on", monthStart(month)).lt("publish_on", monthStart(shiftMonth(month, 1)));
  if (!count) return { ok: false, error: "Add the month's posts first — the calendar is empty." };
  const now = new Date().toISOString();
  const { error } = await db()
    .from("calendar_months")
    .upsert({ brand_id: brandId, month, status: "in_review", submitted_by: me.id, submitted_at: now, reviewer_id: reviewer.id, reviewed_by: null, reviewed_at: null, note: "", updated_at: now }, { onConflict: "brand_id,month" });
  if (error) return { ok: false, error: /calendar_months/.test(error.message) ? NEED_044 : error.message };
  const brand = await getBrand(brandId);
  if (reviewer.id !== me.id)
    after(() =>
      pushTo([reviewer.id], {
        title: `📅 ${me.name} sent a calendar for review`,
        body: `${brand?.name || "A brand"} · ${monthLabel(month)} · ${count} posts`,
        url: `/calendar?brand=${brandId}&month=${month}`,
        tag: `cal-review-${brandId}-${month}`,
      })
    );
  refresh(brandId);
  return { ok: true };
}

/** Reviewer (the one picked, or an admin): approve the month, or ask for changes with a note. */
export async function reviewCalendarMonth(brandId, month, decision, note = "") {
  const me = await requireMember();
  if (!isUuid(brandId) || !isMonth(month) || !["approved", "changes"].includes(decision)) return { ok: false, error: "Invalid request." };
  const r = await monthReview(brandId, month);
  if (!r.ready) return { ok: false, error: NEED_044 };
  if (r.status !== "in_review") return { ok: false, error: "This month isn't waiting for review." };
  if (r.reviewer?.id !== me.id && me.role !== "admin") return { ok: false, error: `Only ${r.reviewer?.name || "the reviewer"} or an admin can review this calendar.` };
  const text = str(note, 2000);
  if (decision === "changes" && !text) return { ok: false, error: "Write what needs to change." };
  const now = new Date().toISOString();
  const { error } = await db()
    .from("calendar_months")
    .update({ status: decision, reviewed_by: me.id, reviewed_at: now, note: text, updated_at: now })
    .eq("brand_id", brandId)
    .eq("month", month);
  if (error) return { ok: false, error: error.message };
  const brand = await getBrand(brandId);
  const to = r.submitter?.id && r.submitter.id !== me.id ? [r.submitter.id] : [];
  after(() =>
    pushTo(to, {
      title: decision === "approved" ? `✅ ${me.name} approved the calendar` : `✏️ ${me.name} asked for changes`,
      body: `${brand?.name || "A brand"} · ${monthLabel(month)}${text ? ` — ${text}` : ""}`.slice(0, 140),
      url: `/calendar?brand=${brandId}&month=${month}`,
      tag: `cal-review-${brandId}-${month}`,
    })
  );
  refresh(brandId);
  return { ok: true };
}

/* ---------------------------- Brand important dates (migration 044) ---------------------------- */

export async function addBrandDate(brandId, input = {}) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: "Only the people who plan the calendar can add dates." };
  if (!isUuid(brandId)) return { ok: false, error: "Brand not found." };
  const title = str(input.title, 120);
  if (!isDay(input.date)) return { ok: false, error: "Pick the date." };
  if (!title) return { ok: false, error: "Write what the date is (e.g. Diwali, store launch)." };
  const kind = DATE_KINDS.some((k) => k.id === input.kind) ? input.kind : "other";
  const { error } = await db()
    .from("brand_dates")
    .insert({ brand_id: brandId, date: input.date, title, kind, yearly: Boolean(input.yearly), note: str(input.note, 500), created_by: me.id });
  if (error) return { ok: false, error: /brand_dates/.test(error.message) ? "Important dates need migration 044 — ask the admin to run it in Supabase." : error.message };
  refresh(brandId);
  return { ok: true };
}

export async function deleteBrandDate(id) {
  const me = await requireMember();
  if (!canEditCalendar(me)) return { ok: false, error: "Only the people who plan the calendar can remove dates." };
  if (!isUuid(id)) return { ok: false, error: "Not found." };
  const { data } = await db().from("brand_dates").delete().eq("id", id).select("brand_id").maybeSingle();
  if (data) refresh(data.brand_id);
  return { ok: true };
}

/* ------------------------- The team's Google Sheet ------------------------- */

const SHEET_LEAD = "Only the creative strategists' team lead can lock the sheet into the calendar.";

/** Which Google Sheet the calendar is updated from. */
export async function saveContentSheetLink(link) {
  const me = await requireMember();
  if (!canLockCalendar(me)) return { ok: false, error: SHEET_LEAD };
  const id = sheetId(link);
  if (!id) return { ok: false, error: "Paste the Google Sheet's link (it starts with docs.google.com/spreadsheets)." };
  try {
    await saveSheetState({ ...(await sheetState()), link: `https://docs.google.com/spreadsheets/d/${id}/edit` });
  } catch (e) {
    return { ok: false, error: e.message };
  }
  revalidatePath("/calendar/sheet");
  return { ok: true };
}

const shown = (p, f) => {
  if (f === "refs") return (p.refs || []).join("\n");
  if (f === "extra") return (p.extra || []).filter((x) => x.value).map((x) => `${x.label}: ${x.value}`).join("\n");
  return String(p[f] ?? "");
};

/** What's different in the sheet since it was last locked in. Changes nothing. */
export async function checkContentSheet() {
  const me = await requireMember();
  if (!canLockCalendar(me)) return { ok: false, error: SHEET_LEAD };
  try {
    const state = await sheetState();
    if (!state?.link) return { ok: false, error: "Add the Google Sheet's link first." };
    const plan = await sheetPlan(state.link);
    return {
      ok: true,
      unknown: plan.unknown,
      brands: plan.brands.map((b) => ({
        id: b.id,
        name: b.name,
        undated: b.undated.length,
        changes: b.changes.map((c) => {
          const p = c.type === "add" ? c.post : c.item;
          return {
            key: `${b.id}:${c.key}`,
            type: c.type,
            first: Boolean(c.first),
            tasked: Boolean(c.item?.task_id),
            title: p.title,
            kind: p.kind,
            publish_on: p.publish_on,
            ...(c.type === "edit" && { fields: c.fields.map((f) => ({ id: f, label: FIELD_LABEL[f], from: shown(c.item, f).slice(0, 600), to: shown(c.post, f).slice(0, 600) })) }),
          };
        }),
      })),
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/**
 * Lock the sheet into the calendar.
 *   take  keys of the changes to make · seen  keys of every change that was on screen
 * The sheet is read again here; anything written in it after it was checked has another key, so it waits for next time.
 */
export async function lockContentSheet({ take = [], seen = [] } = {}) {
  const me = await requireMember();
  if (!canLockCalendar(me)) return { ok: false, error: SHEET_LEAD };
  const wanted = new Set(take);
  const viewed = new Set(seen);
  const stamp = new Date().toISOString();
  const done = { added: 0, changed: 0, removed: 0 };
  const failed = [];
  let later = 0;
  try {
    const state = await sheetState();
    if (!state?.link) return { ok: false, error: "Add the Google Sheet's link first." };
    const plan = await sheetPlan(state.link);
    const base = { ...plan.base };
    for (const b of plan.brands) {
      const next = new Map((base[b.id] || []).filter((x) => b.known.has(x.id)).map((x) => [x.id, x.f]));
      for (const x of b.same) next.set(x.id, x.f);
      const chosen = [];
      for (const c of b.changes) {
        const key = `${b.id}:${c.key}`;
        if (!viewed.has(key)) later++;
        else if (wanted.has(key)) chosen.push(c);
        else if (c.first) next.set(c.id, c.f); // looked at and left: the calendar's version stands until the sheet changes again
      }

      const adds = chosen.filter((c) => c.type === "add").map((c) => ({ c, id: crypto.randomUUID() }));
      if (adds.length) {
        const rows = adds.map(({ c, id }) => ({ ...c.post, id, brand_id: b.id, created_by: me.id, created_at: stamp, platform: platformValue(c.post.platform) }));
        const { error } = await db().from("calendar_items").insert(rows);
        if (error) failed.push(`${b.name}: ${friendly(error)}`);
        else {
          done.added += rows.length;
          for (const { c, id } of adds) next.set(id, c.f);
        }
      }

      for (const c of chosen.filter((x) => x.type === "edit")) {
        const patch = patchOf(c);
        if ("platform" in patch) patch.platform = platformValue(patch.platform);
        const { error } = await db().from("calendar_items").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", c.id);
        if (error) {
          failed.push(`${c.item.title.slice(0, 60)}: ${friendly(error)}`);
          continue;
        }
        done.changed++;
        next.set(c.id, c.f);
        await syncLinked(me, c.item, { ...c.item, ...patch });
        if ("notes" in patch) await notesChanged(me, c.item);
      }

      const gone = chosen.filter((c) => c.type === "remove" && !c.tasked).map((c) => c.id);
      if (gone.length) {
        // Checked again here: a post given out as a task in the meantime stays
        const { error, count } = await db().from("calendar_items").delete({ count: "exact" }).in("id", gone).is("task_id", null).eq("status", "planned");
        if (error) failed.push(`${b.name}: ${error.message}`);
        else {
          done.removed += count || 0;
          for (const id of gone) next.delete(id);
        }
      }
      base[b.id] = [...next].map(([id, f]) => ({ id, f }));
      if (chosen.length) refresh(b.id);
      await saveSheetBase(base); // brand by brand, so a stop halfway doesn't lose what's been done
    }
    await saveSheetState({ ...state, at: stamp, by: me.name, ...done });
  } catch (e) {
    return { ok: false, error: e.message, ...done };
  }
  revalidatePath("/calendar/sheet");
  return { ok: true, ...done, later, failed };
}
