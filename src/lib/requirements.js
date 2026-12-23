import "server-only";
import { MAX_FILE, MAX_FILE_MB } from "@/lib/fileLimit";
import { after } from "next/server";
import { db } from "@/lib/supabase/server";
import { pushTo } from "@/lib/push";
import { dmContacts } from "@/lib/dm";
import { mediaLinks } from "@/lib/media";
import { safeFileName } from "@/lib/fileName";

// Requirements: someone asks their team lead (or their manager / CBO, e.g. when the team lead is off) for
// something and both sides track it. The receiver can start it, say no, pass it up, or upload the files /
// assets and submit — the requirement is then done and the files go back to the person who asked.

export const REQ_STATUSES = [
  { id: "open", label: "New", color: "#3b82f6" },
  { id: "in_progress", label: "Working on it", color: "#f59e0b" },
  { id: "done", label: "Done", color: "#10b981" },
  { id: "rejected", label: "Can't do", color: "#94a3b8" },
];
export const REQ_CATEGORIES = [
  { id: "equipment", label: "Equipment" },
  { id: "software", label: "Software / tool" },
  { id: "access", label: "Access / login" },
  { id: "assets", label: "Assets / content" },
  { id: "leads", label: "Leads / data" },
  { id: "pitch", label: "Proposal / deck / case study" },
  { id: "pricing", label: "Pricing / discount approval" },
  { id: "help", label: "Help / guidance" },
  { id: "other", label: "Other" },
];
export const OPEN_REQ = ["open", "in_progress"];
const isStaff = (m) => m.role === "admin" || m.role === "ops";
const BUCKET = "lead-docs";
export const REQ_MAX_FILE = MAX_FILE;
const FIELDS = "*, from:members!requirements_from_id_fkey(id, name), to:members!requirements_to_id_fkey(id, name)";

/** People `me` can send a requirement to (heads and team leads above them; heads ↔ heads). */
export async function recipients(me) {
  return (await dmContacts(me)).filter((c) => c.rank <= 1).map(({ id, name, label }) => ({ id, name, label }));
}

/**
 * Who `me` can pass a requirement to: the heads / team leads above them, plus — for a manager, CBO or team
 * lead — everyone in the groups they run (Krrish sees all of Designers, Video Editors, Production…).
 * Admin: everyone.
 */
export async function passTargets(me) {
  const all = await dmContacts(me);
  return (me.role === "admin" ? all : all.filter((c) => c.rank <= 2)).map(({ id, name, label }) => ({ id, name, label }));
}

/** box: "inbox" (sent to me) | "sent" (by me) | "all" (admin / ops) */
export async function listRequirements(me, box) {
  let q = db().from("requirements").select(FIELDS).order("created_at", { ascending: false }).limit(500);
  if (box === "all" && isStaff(me)) {
    /* everything */
  } else if (box === "sent") q = q.eq("from_id", me.id);
  else q = q.eq("to_id", me.id);
  // My inbox also keeps what I passed on, so I can follow it and check the work when it comes back
  const withPassed = box !== "sent" && !(box === "all" && isStaff(me));
  const [{ data, error }, { data: passed }] = await Promise.all([
    q,
    withPassed ? db().from("requirements").select(FIELDS).contains("history", JSON.stringify([{ type: "forward", by: me.id }])).order("created_at", { ascending: false }).limit(200) : { data: [] },
  ]);
  if (error) return { items: [], missing: /requirements/.test(error.message) };
  let rows = data || [];
  if (withPassed) {
    const have = new Set(rows.map((r) => r.id));
    rows = [...rows, ...(passed || []).filter((r) => !have.has(r.id) && r.from_id !== me.id)].sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  return { items: (await signFiles(rows)).map((r) => ({ ...r, unread: isUnread(r, me.id), passed_on: r.to_id !== me.id && forwardersOf(r).includes(me.id) })) };
}

/** Files delivered on a requirement are private: lasting links through /api/media (view + download). */
async function signFiles(items) {
  const paths = [...new Set(items.flatMap((r) => (r.history || []).flatMap((h) => (h.files || []).map((f) => f.path))).filter(Boolean))];
  if (!paths.length) return items;
  const v = mediaLinks(paths);
  const d = Object.fromEntries(paths.map((p) => [p, `${v[p]}&download=1`]));
  return items.map((r) => ({
    ...r,
    history: (r.history || []).map((h) => (h.files ? { ...h, files: h.files.map((f) => ({ ...f, href: v[f.path] || "", download: d[f.path] || "" })) } : h)),
  }));
}

/** The person asking uploads a reference document, before the requirement exists (it's sent with it). */
export async function reqRefUploadUrl(me, fileName, size) {
  if (!(size > 0) || size > REQ_MAX_FILE) return { ok: false, error: `"${String(fileName || "File").slice(0, 80)}" can't be attached — files must be under ${MAX_FILE_MB} MB.` };
  const safe = safeFileName(fileName);
  const path = `${refPrefix(me.id)}${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safe}`;
  const { data, error } = await db().storage.from(BUCKET).createSignedUploadUrl(path);
  if (error) return { ok: false, error: error.message };
  return { ok: true, path: data.path, token: data.token };
}
const refPrefix = (meId) => `req/new/${meId}/`;

/** The receiver uploads a file for a requirement (signed upload URL, straight to storage). */
export async function reqUploadUrl(me, id, fileName, size) {
  const { data: r } = await db().from("requirements").select("id, to_id").eq("id", id).maybeSingle();
  if (!r) return { ok: false, error: "Requirement not found." };
  if (r.to_id !== me.id && !isStaff(me)) return { ok: false, error: "Only the person it was sent to can upload." };
  if (!(size > 0) || size > REQ_MAX_FILE) return { ok: false, error: `Files must be under ${MAX_FILE_MB} MB.` };
  const safe = safeFileName(fileName);
  const path = `req/${id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safe}`;
  const { data, error } = await db().storage.from(BUCKET).createSignedUploadUrl(path);
  if (error) return { ok: false, error: error.message };
  return { ok: true, path: data.path, token: data.token };
}

/** Something on this requirement happened after I last opened it, and it wasn't me who did it. */
export function isUnread(r, meId) {
  const last = [...(r.history || [])].reverse().find((h) => h.by && h.by !== meId);
  if (!last?.at) return false;
  if (r.from_id !== meId && r.to_id !== meId) return false;
  const seen = r.from_id === meId ? r.from_seen_at : r.to_seen_at;
  if (seen === undefined) return false; // before migration 033
  return !seen || last.at > seen;
}

/**
 * inbox: open ones sent to me · sent: open ones I asked for · badge: the sidebar number — open ones waiting
 * on me, plus anything with a reply / update I haven't opened yet (either side).
 */
export async function requirementCounts(meId) {
  const since = new Date(Date.now() - 60 * 864e5).toISOString();
  let { data, error } = await db()
    .from("requirements")
    .select("id, from_id, to_id, status, history, from_seen_at, to_seen_at")
    .or(`from_id.eq.${meId},to_id.eq.${meId}`)
    .gte("updated_at", since)
    .limit(500);
  // Open ones older than 60 days still count as waiting
  if (!error) {
    const { data: old } = await db().from("requirements").select("id, from_id, to_id, status").eq("to_id", meId).in("status", OPEN_REQ).lt("updated_at", since).limit(500);
    data = [...(data || []), ...(old || [])];
  }
  if (error && /seen_at/.test(error.message)) {
    // before migration 033 — just the open counts
    ({ data, error } = await db().from("requirements").select("id, from_id, to_id, status").or(`from_id.eq.${meId},to_id.eq.${meId}`).in("status", OPEN_REQ).limit(500));
  }
  if (error) return { inbox: 0, sent: 0, unread: 0, badge: 0 };
  const rows = data || [];
  const open = (r) => OPEN_REQ.includes(r.status);
  const inbox = rows.filter((r) => r.to_id === meId && open(r));
  const unread = rows.filter((r) => isUnread(r, meId));
  return {
    inbox: inbox.length,
    sent: rows.filter((r) => r.from_id === meId && open(r)).length,
    unread: unread.length,
    sentUnread: unread.filter((r) => r.from_id === meId).length,
    badge: new Set([...inbox, ...unread].map((r) => r.id)).size,
  };
}

/** I opened it: its replies / updates are read. */
export async function markRequirementSeen(me, id) {
  const { data: r } = await db().from("requirements").select("id, from_id, to_id").eq("id", id).maybeSingle();
  if (!r) return;
  const now = new Date().toISOString();
  if (r.from_id === me.id) await db().from("requirements").update({ from_seen_at: now }).eq("id", id);
  if (r.to_id === me.id) await db().from("requirements").update({ to_seen_at: now }).eq("id", id);
}

const clean = (v, max) => String(v ?? "").trim().slice(0, max);

export async function createRequirement(me, input) {
  const title = clean(input.title, 160);
  if (!title) return { ok: false, error: "Write what you need." };
  const to = await recipients(me);
  const target = to.find((r) => r.id === input.to_id);
  if (!target) return { ok: false, error: "Pick your team lead or manager." };
  // Reference documents: kept on the "created" step, so whoever it's passed to has them too
  const files = (Array.isArray(input.files) ? input.files : [])
    .filter((f) => typeof f?.path === "string" && f.path.startsWith(refPrefix(me.id)) && !f.path.includes(".."))
    .slice(0, 20)
    .map((f) => ({ path: f.path, name: clean(f.name || "file", 200), size: Number(f.size) || 0, type: clean(f.type, 100) }));
  const row = {
    title,
    details: clean(input.details, 4000),
    category: REQ_CATEGORIES.some((c) => c.id === input.category) ? input.category : "other",
    priority: ["high", "medium", "low"].includes(input.priority) ? input.priority : "medium",
    from_id: me.id,
    to_id: target.id,
    needed_by: /^\d{4}-\d{2}-\d{2}$/.test(input.needed_by || "") ? input.needed_by : null,
    history: [{ at: new Date().toISOString(), by: me.id, type: "created", ...(files.length ? { files } : {}) }],
  };
  const { data, error } = await db().from("requirements").insert(row).select("id").single();
  if (error) return { ok: false, error: /requirements/.test(error.message) ? "Requirements aren't set up yet — run migration 019 in Supabase." : error.message };
  after(() => pushTo([target.id], { title: `${row.priority === "high" ? "🔴" : "📌"} ${me.name} needs something`, body: files.length ? `${title} · 📎 ${files.length} file${files.length > 1 ? "s" : ""}` : title, url: `/requirements?box=inbox&open=${data.id}`, tag: `req-${data.id}` }));
  return { ok: true, id: data.id };
}

/**
 * Passed down a chain (Udit → Krish → Ananya): the person who passed it to `memberId` checks their work before
 * it goes back to the requester. null when it came straight from the requester.
 */
export function passedBy(r, memberId) {
  const f = [...(r.history || [])].reverse().find((h) => h.type === "forward" && h.to === memberId);
  return f && f.by !== r.from_id && f.by !== memberId ? f.by : null;
}
/** Everyone who passed it on (they keep seeing it and hear what happens). */
export const forwardersOf = (r) => [...new Set((r.history || []).filter((h) => h.type === "forward").map((h) => h.by))].filter((x) => x !== r.from_id);
/** The work came back up for a check: the last step is a submission waiting on the current receiver. */
export function checkPending(r) {
  const last = [...(r.history || [])].reverse().find((h) => ["delivered", "approved", "sent_back", "forward", "status"].includes(h.type));
  return Boolean(last?.type === "delivered" && last.review && last.for === r.to_id && ["open", "in_progress"].includes(r.status)) ? last : null;
}

const STATUS_PUSH = { in_progress: "⏳ Working on it", done: "✅ Done", rejected: "✖️ Can't do", open: "↩️ Reopened" };

/**
 * One change: { status } (receiver; requester may only reopen or withdraw), { forward: memberId } (receiver),
 * { deliver: { files, links }, direct } (receiver: submits it; `direct` goes straight to the requester, without the
 * check by whoever passed it on), { note } (either side). Every change is added to the history and the other side is notified.
 */
export async function updateRequirement(me, id, change) {
  const { data: r } = await db().from("requirements").select("*").eq("id", id).maybeSingle();
  if (!r) return { ok: false, error: "Requirement not found." };
  const receiver = r.to_id === me.id || isStaff(me);
  const requester = r.from_id === me.id;
  const forwarders = forwardersOf(r);
  const forwarder = forwarders.includes(me.id);
  if (!receiver && !requester && !forwarder) return { ok: false, error: "This isn't yours." };
  // Whoever passed it to the person doing it checks the work before it goes back (only for the person doing it)
  const checker = r.to_id === me.id ? passedBy(r, me.id) : null;
  const pending = checkPending(r);
  const everyone = (...extra) => [r.from_id, r.to_id, ...forwarders, ...extra];
  const now = new Date().toISOString();
  const patch = { updated_at: now };
  const event = { at: now, by: me.id };
  let notify = [];
  let push = null;
  const note = clean(change.note, 2000);

  if (change.approve) {
    // The middle person checked it: done, back to the requester with the files that were submitted
    if ((r.to_id !== me.id && me.role !== "admin") || !pending) return { ok: false, error: "Nothing is waiting for your check." };
    patch.status = "done";
    patch.closed_at = now;
    Object.assign(event, { type: "approved", of: pending.by, ...(note ? { note } : {}) });
    notify = [r.from_id, pending.by, r.to_id];
    const n = (pending.files || []).length + (pending.links || []).length;
    push = { title: n ? `📦 ${me.name} sent you ${n} file${n > 1 ? "s" : ""}` : `✅ Done: ${r.title}`, body: n ? r.title : `${me.name} checked it — it's done.` };
  } else if (change.sendBack) {
    if ((r.to_id !== me.id && me.role !== "admin") || !pending) return { ok: false, error: "Nothing is waiting for your check." };
    if (!note) return { ok: false, error: "Write what to change." };
    patch.to_id = pending.by;
    patch.status = "in_progress";
    Object.assign(event, { type: "sent_back", to: pending.by, note });
    notify = [pending.by, r.to_id];
    push = { title: `↩️ ${me.name} sent it back`, body: note };
  } else if (checker && receiver && !(change.deliver && change.direct) && (change.deliver || change.status === "done")) {
    // Done by the person it was passed to → it goes up to the one who passed it, for a check
    const prefix = `req/${r.id}/`;
    const files = (Array.isArray(change.deliver?.files) ? change.deliver.files : [])
      .filter((f) => typeof f?.path === "string" && f.path.startsWith(prefix) && !f.path.includes(".."))
      .slice(0, 20)
      .map((f) => ({ path: f.path, name: clean(f.name || "file", 200), size: Number(f.size) || 0, type: clean(f.type, 100) }));
    const links = (Array.isArray(change.deliver?.links) ? change.deliver.links : []).map((l) => clean(l, 1000)).filter((l) => /^https?:\/\//i.test(l)).slice(0, 10);
    if (change.deliver && !files.length && !links.length) return { ok: false, error: "Upload a file or add a link first." };
    patch.to_id = checker;
    patch.status = "in_progress";
    Object.assign(event, { type: "delivered", review: true, for: checker, files, links, ...(note ? { note } : {}) });
    notify = [checker];
    push = { title: `🔍 ${me.name} finished — check it`, body: `${r.title} · approve it to send it back.` };
  } else if (change.status) {
    if (!receiver && !requester) return { ok: false, error: "Only the person it was sent to can change this." };
    if (!REQ_STATUSES.some((s) => s.id === change.status)) return { ok: false, error: "Unknown status." };
    // The requester can withdraw (rejected) or reopen; everything else is the receiver's call
    if (!receiver && !(change.status === "rejected" || change.status === "open")) return { ok: false, error: "Only the person it was sent to can change this." };
    patch.status = change.status;
    patch.closed_at = OPEN_REQ.includes(change.status) ? null : now;
    Object.assign(event, { type: "status", status: change.status, ...(note ? { note } : {}) });
    notify = [r.from_id, r.to_id, ...forwarders];
    push = { title: `${STATUS_PUSH[change.status]}: ${r.title}`, body: note || `${me.name} updated your requirement` };
  } else if (change.deliver) {
    if (pending) return { ok: false, error: "Approve it or send it back first." };
    // Submit: it goes back to the requester, with files / links if there are any, and the requirement is done
    if (!receiver) return { ok: false, error: "Only the person it was sent to can submit." };
    notify = forwarders;
    const prefix = `req/${r.id}/`;
    const files = (Array.isArray(change.deliver.files) ? change.deliver.files : [])
      .filter((f) => typeof f?.path === "string" && f.path.startsWith(prefix) && !f.path.includes(".."))
      .slice(0, 20)
      .map((f) => ({ path: f.path, name: clean(f.name || "file", 200), size: Number(f.size) || 0, type: clean(f.type, 100) }));
    const links = (Array.isArray(change.deliver.links) ? change.deliver.links : [])
      .map((l) => clean(l, 1000))
      .filter((l) => /^https?:\/\//i.test(l))
      .slice(0, 10);
    patch.status = "done";
    patch.closed_at = now;
    Object.assign(event, { type: "delivered", files, links, ...(note ? { note } : {}) });
    notify = [r.from_id, r.to_id, ...notify];
    const what = files.length ? `${files.length} file${files.length > 1 ? "s" : ""}` : "a link";
    push = files.length || links.length ? { title: `📦 ${me.name} sent you ${what}`, body: r.title } : { title: `✅ Done: ${r.title}`, body: note || `${me.name} finished it.` };
  } else if (change.forward) {
    if (r.to_id !== me.id && !isStaff(me)) return { ok: false, error: "Only the person it was sent to can pass it on." };
    const up = await passTargets(me);
    const target = up.find((x) => x.id === change.forward);
    if (!target || target.id === r.from_id) return { ok: false, error: "You can pass it to your manager, another manager, or someone in your team." };
    patch.to_id = target.id;
    // Their own brief for the person it goes to, on top of what was asked
    const brief = clean(change.brief, 4000);
    Object.assign(event, { type: "forward", to: target.id, ...(brief ? { brief } : {}), ...(note ? { note } : {}) });
    notify = [target.id, r.from_id, r.to_id, ...forwarders];
    push = { title: `📌 ${me.name} passed you a requirement`, body: r.title };
  } else if (note) {
    Object.assign(event, { type: "note", note });
    notify = everyone();
    push = { title: `💬 ${me.name} on "${r.title}"`, body: note };
  } else return { ok: false, error: "Nothing to change." };

  patch.history = [...(r.history || []), event];
  const { error } = await db().from("requirements").update(patch).eq("id", id);
  if (error) return { ok: false, error: error.message };
  if (push) after(() => pushTo([...new Set(notify)].filter((x) => x && x !== me.id), { ...push, body: String(push.body).slice(0, 140), url: `/requirements?open=${id}`, tag: `req-${id}` }));
  return { ok: true };
}

/** Names for the people in histories. */
export async function memberNames(ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return {};
  const { data } = await db().from("members").select("id, name").in("id", list);
  return Object.fromEntries((data || []).map((m) => [m.id, m.name]));
}

/** Whose screens a change to a requirement matters to: who asked, who has it, and everyone it went through. */
export async function requirementAudience(id) {
  const { data: r } = await db().from("requirements").select("from_id, to_id, history").eq("id", id).maybeSingle();
  if (!r) return null;
  const to = [r.from_id, r.to_id, ...(r.history || []).flatMap((h) => [h.by, h.to, h.for])].filter(Boolean);
  return { to: [...new Set(to)], ids: [] };
}

/** The step where the requirement was handed to someone as a task, or null. */
export const taskStep = (r) => [...(r.history || [])].reverse().find((h) => h.type === "task") || null;

/**
 * A task made from a requirement was approved by whoever gave it (the person the requirement was sent to): the
 * requirement is done and the approved files go straight back to the person who asked. Nothing when the task
 * wasn't made from a requirement.
 */
export async function closeRequirementFromTask(task, me) {
  const { data: rows, error } = await db()
    .from("requirements")
    .select("*")
    .contains("history", JSON.stringify([{ type: "task", task_id: task.id }]))
    .in("status", OPEN_REQ)
    .limit(1);
  const r = rows?.[0];
  if (error || !r) return null;
  const { data: work } = await db().from("task_files").select("*").eq("task_id", task.id).eq("role", "deliverable").eq("revision", task.revision).order("created_at");
  const files = (work || []).filter((f) => f.storage_path).map((f) => ({ path: f.storage_path, name: f.name || "file", size: Number(f.size) || 0, type: "" }));
  const links = (work || []).map((f) => (f.storage_path ? "" : f.url)).filter((u) => /^https?:\/\//i.test(u || "")).slice(0, 10);
  const { data: notes } = await db().from("task_events").select("data").eq("task_id", task.id).eq("type", "note").eq("data->>revision", String(task.revision)).order("created_at", { ascending: false }).limit(1);
  const now = new Date().toISOString();
  const doer = task.assignee?.name?.split(" ")[0] || "the team";
  const note = [`Made by ${doer}, approved by ${me.name.split(" ")[0]}.`, notes?.[0]?.data?.text].filter(Boolean).join("\n");
  const event = { at: now, by: me.id, type: "delivered", task_id: task.id, files: files.slice(0, 20), links, note };
  const { error: upErr } = await db().from("requirements").update({ status: "done", closed_at: now, updated_at: now, history: [...(r.history || []), event] }).eq("id", r.id);
  if (upErr) return null;
  const n = files.length + links.length;
  const to = [r.from_id, ...forwardersOf(r)].filter((x) => x && x !== me.id);
  if (to.length)
    after(() => pushTo([...new Set(to)], { title: n ? `📦 ${me.name} sent you ${n} file${n > 1 ? "s" : ""}` : `✅ Done: ${r.title}`, body: String(r.title).slice(0, 140), url: `/requirements?open=${r.id}`, tag: `req-${r.id}` }));
  return r.id;
}
