import "server-only";
import { db } from "@/lib/supabase/server";
import { fileLinks } from "@/lib/fileLinks";
import { pushTo } from "@/lib/push";
import { MAKER_KINDS, OPEN_TASK, taskKindLabel } from "@/lib/constants";
import { canAssignTasks, canViewTask, headsTeam, leadTeam, myTeam, ownInReview, reviewRights } from "@/lib/permissions";
import { cboIds, operationsHeadIds, runnersOf, teamLeadIdsOf } from "@/lib/groups";
import { listGroups } from "@/lib/leads";
import { mediaLinks } from "@/lib/media";

// "*" so newer columns (priority, migration 017) come along when they exist
export const TASK_FIELDS =
  "*, " +
  "brand:brands(id, name, lead_id), assignee:members!tasks_assignee_id_fkey(id, name), assigner:members!tasks_assigned_by_fkey(id, name), " +
  // Set when the task was given from a brand's content calendar (a post / reel planned there)
  "calendar:calendar_items!calendar_items_task_id_fkey(id, publish_on, platform)";

/**
 * TASK_FIELDS for lists: only the columns a list shows or sorts by. Every task is read on each load and live
 * refresh of the home and tasks pages, so the brief, reminder times, hold history and links to other tasks stay
 * out. One task's page (getTask) still reads everything. If a list needs another column, add it here.
 */
export const TASK_LIST_FIELDS = TASK_FIELDS.replace(
  "*, ",
  "id, brand_id, title, kind, assignee_id, assigned_by, due_at, status, revision, feedback, done_at, created_at, updated_at, priority, hold_reason, lead_ok_at, campaign_id, ",
).replace("brands(id, name, lead_id)", "brands(id, name)");

/** Runs a task list query; before migration 049 (no campaign_id yet) it asks again without campaigns. */
export async function selectTasks(build) {
  const res = await build(TASK_LIST_FIELDS);
  if (res.error && /campaign_id/.test(res.error.message)) return build(TASK_LIST_FIELDS.replace("campaign_id, ", ""));
  return res;
}

const isUuid = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ""));

/**
 * Team leads who check a person's work before their manager: the team leads of the (non-CBO) groups
 * they're in, not counting themselves. { memberId: [leadId…] }
 */
export async function leadsByMember() {
  const map = {};
  for (const g of await listGroups()) {
    if (g.kind === "execution") continue;
    const leads = teamLeadIdsOf(g);
    if (!leads.length) continue;
    for (const m of g.members || []) map[m.id] = [...new Set([...(map[m.id] || []), ...leads.filter((l) => l !== m.id)])];
  }
  return map;
}

/**
 * Marks tasks still with the team lead: completed, the doer has a team lead, the lead hasn't approved it
 * yet, and the lead didn't give the task themselves. Adds `lead_ids` and `with_lead` to each task.
 */
export async function withLeadFlags(tasks) {
  if (!tasks?.length) return tasks || [];
  const leads = await leadsByMember();
  return tasks.map((t) => {
    const ids = leads[t.assignee_id] || [];
    return { ...t, lead_ids: ids, with_lead: t.status === "completed" && ids.length > 0 && !t.lead_ok_at && !ids.includes(t.assigned_by) };
  });
}

/**
 * Tasks for a view:
 *   mine     → assigned to me
 *   review   → waiting on a head (completed / client asked for changes) — mine if I'm a head, all for staff
 *   assigned → tasks I assigned
 *   brand    → one brand's tasks
 *   all      → everything (heads / staff)
 */
export async function listTasks(me, { view = "mine", brandId, status } = {}) {
  if (view !== "mine" && !canAssignTasks(me)) return [];
  const { data, error } = await selectTasks((fields) => {
    let q = db().from("tasks").select(fields).order("due_at", { ascending: true, nullsFirst: false }).limit(2000);
    if (view === "mine") q = q.eq("assignee_id", me.id);
    else if (view === "review") q = q.in("status", ["completed", "client_rejected"]);
    else if (view === "assigned") q = q.eq("assigned_by", me.id);
    if (brandId) q = q.eq("brand_id", brandId);
    if (status) q = q.eq("status", status);
    return q;
  });
  if (error) return [];
  return withLeadFlags(data || []);
}

/** One task with its files (signed links) and history, or null if this member can't see it. */
export async function getTask(me, id) {
  if (!isUuid(id)) return null;
  const { data: t } = await db().from("tasks").select(TASK_FIELDS).eq("id", id).maybeSingle();
  if (!t || !canViewTask(me, t, [t.calendar].flat().some(Boolean))) return null;
  const [flagged] = await withLeadFlags([t]);
  Object.assign(t, flagged);
  // A shoot shows the reference files of the post it's for, so Production has the same brief
  const fileTasks = t.for_task_id ? [id, t.for_task_id] : [id];
  const [{ data: allFiles }, { data: events }, raws, forTask, { data: folders }, { data: post }] = await Promise.all([
    db().from("task_files").select("*, uploader:members(name)").in("task_id", fileTasks).order("created_at"),
    db().from("task_events").select("id, task_id, type, data, created_at, actor_id, actor:members(name)").eq("task_id", id).order("created_at", { ascending: false }).limit(100),
    rawRequests(id),
    t.for_task_id ? forTaskOf(t.for_task_id) : null,
    // The Drive folders its work goes into (empty before migration 035)
    db().from("task_folders").select("drive_id, path, note").eq("task_id", id).order("sort"),
    // Notes of the calendar post it was made from — read live, so later changes show up
    db().from("calendar_items").select("notes").eq("task_id", id).limit(1),
  ]);
  const files = (allFiles || []).filter((f) => f.task_id === id || f.role === "reference").map((f) => (f.task_id === id ? f : { ...f, from_main: true }));
  const paths = files.filter((f) => f.storage_path).map((f) => f.storage_path);
  let signed = {};
  if (paths.length) {
    signed = mediaLinks(paths);
  }
  const notes = post?.[0]?.notes || "";
  return { ...t, files: files.map((f) => fileLinks(f, signed)), events: events || [], raws, forTask, folders: folders || [], notes: (t.brief || "").includes(notes) ? "" : notes, instructions: (events || []).filter((e) => e.type === "instruction" && e.data?.text).reverse() };
}

/**
 * The "shoot" tasks production was given for this task (raw photos / footage), each with the files it
 * delivered. Empty before migration 027.
 */
async function rawRequests(taskId) {
  const { data, error } = await db()
    .from("tasks")
    .select("id, title, status, due_at, revision, brief, feedback, created_at, assignee_id, assignee:members!tasks_assignee_id_fkey(id, name)")
    .eq("for_task_id", taskId)
    .order("created_at");
  if (error || !data?.length) return [];
  const { data: files } = await db()
    .from("task_files")
    .select("*")
    .in("task_id", data.map((r) => r.id))
    .eq("role", "deliverable")
    .order("created_at");
  const { data: events } = await db()
    .from("task_events")
    .select("id, task_id, type, data, created_at, actor_id, actor:members(name)")
    .in("task_id", data.map((r) => r.id))
    .in("type", ["note", "ask", "ask_reply"])
    .order("created_at");
  const notes = (events || []).filter((e) => e.type === "note");
  const paths = (files || []).filter((f) => f.storage_path).map((f) => f.storage_path);
  let signed = {};
  if (paths.length) {
    signed = mediaLinks(paths);
  }
  return data.map((r) => ({
    ...r,
    files: (files || []).filter((f) => f.task_id === r.id).map((f) => fileLinks(f, signed)),
    notes: notes.filter((n) => n.task_id === r.id && n.data?.text),
    ask: lastAsk((events || []).filter((e) => e.task_id === r.id), r.assignee_id),
  }));
}

/** The latest "any update?" asked of Production on a shoot, with their reply if they've answered. */
function lastAsk(events, to) {
  const ask = [...events].reverse().find((e) => e.type === "ask" && e.data?.to === to);
  if (!ask) return null;
  const reply = events.find((e) => e.type === "ask_reply" && e.actor_id === to && e.created_at > ask.created_at);
  return { by: ask.actor?.name || "", text: ask.data?.text || "", at: ask.created_at, reply: reply ? { text: reply.data?.text || "", at: reply.created_at } : null };
}

/** The task a shoot was asked for: its title and who is waiting on it. */
async function forTaskOf(id) {
  const { data } = await db().from("tasks").select("id, title, kind, status, assignee:members!tasks_assignee_id_fkey(id, name)").eq("id", id).maybeSingle();
  return data || null;
}

/** Who shares approved work with clients: the CBO and the admins. */
export async function sharerIds() {
  const [groups, { data: admins }] = await Promise.all([listGroups(), db().from("members").select("id").eq("role", "admin").eq("active", true)]);
  return [...new Set([...cboIds(groups), ...(admins || []).map((m) => m.id)])];
}

/**
 * Whose screens a change to these tasks matters to: the person doing it, who gave it (or passed it on), their
 * team leads and managers, and admin — plus the CBOs once it's ready for the client. For pingLive("tasks", …).
 */
export async function taskAudience(...tasks) {
  const list = tasks.filter(Boolean);
  if (!list.length) return false;
  const [groups, { data: admins, error }, { data: passed }] = await Promise.all([
    listGroups(),
    db().from("members").select("id").eq("role", "admin").eq("active", true),
    db().from("task_events").select("actor_id").in("task_id", list.map((t) => t.id).filter(Boolean)).eq("type", "edited").eq("data->>forwarded", "true"),
  ]);
  if (error || !groups.length) return null; // can't tell — everyone reloads, like before
  const to = new Set([...(admins || []).map((m) => m.id), ...(passed || []).map((e) => e.actor_id).filter(Boolean)]);
  const ids = new Set();
  for (const t of list) {
    for (const x of [t.id, t.for_task_id]) if (x) ids.add(x);
    for (const x of [t.assignee_id, t.assigned_by]) if (x) to.add(x);
    for (const g of groups) if ((g.members || []).some((m) => m.id === t.assignee_id)) [...teamLeadIdsOf(g), ...runnersOf(g)].forEach((x) => to.add(x));
    if (["ready", "sent_to_client"].includes(t.status)) operationsHeadIds(groups).forEach((x) => to.add(x));
  }
  return { to: [...to], ids: [...ids] };
}

/** People in the Production group(s), team leads first — who raw photos / footage can be asked from. */
export async function productionPeople() {
  const groups = (await listGroups()).filter((g) => g.kind === "production");
  const leads = new Set(groups.flatMap(teamLeadIdsOf));
  const byId = new Map();
  for (const g of groups) for (const m of g.members) if (m.active) byId.set(m.id, { id: m.id, name: m.name, lead: leads.has(m.id) });
  return [...byId.values()].sort((a, b) => Number(b.lead) - Number(a.lead) || a.name.localeCompare(b.name));
}

/** People who can take tasks: active members of the designer / developer / video groups (and heads). */
/** Members who head at least one group or run groups as CBO (Krish, Udit, Arushi…). */
export async function headIds() {
  const { data, error } = await db().from("groups").select("*");
  return error ? [] : [...new Set((data || []).flatMap(runnersOf))];
}

/** A head who runs teams gives work to their own team and to the other heads — not to other heads' teams. */
function headRule(me) {
  return me && me.role !== "admin" && headsTeam(me);
}

/** May `me` give a task to this person? */
export async function canAssignTo(me, memberId) {
  if (!headRule(me)) return true;
  if (memberId === me.id || myTeam(me).includes(memberId)) return true;
  return (await headIds()).includes(memberId);
}

/**
 * People who can take tasks, with their open work: the designer / developer / video / … groups and the heads.
 * Pass `me` to get only the people *they* may assign to (a head: their team + the other heads + themselves).
 */
export async function listMakers(me) {
  const [{ data }, heads] = await Promise.all([
    db()
      .from("groups")
      .select("kind, group_members(member:members(id, name, active))")
      .in("kind", [...MAKER_KINDS, "execution", "sales", "strategy"]),
    headIds(),
  ]);
  const byId = new Map();
  for (const g of data || []) {
    for (const gm of g.group_members || []) {
      const m = gm.member;
      if (!m?.active) continue;
      const cur = byId.get(m.id) || { id: m.id, name: m.name, kinds: [] };
      cur.kinds.push(g.kind);
      byId.set(m.id, cur);
    }
  }
  if (heads.length) {
    const missing = heads.filter((id) => !byId.has(id));
    if (missing.length) {
      const { data: rows } = await db().from("members").select("id, name, active").in("id", missing);
      for (const m of rows || []) if (m.active) byId.set(m.id, { id: m.id, name: m.name, kinds: [] });
    }
    for (const id of heads) byId.get(id)?.kinds.push("head");
  }
  // Who shows up: everyone in a maker / creative strategist / sales group, plus the managers and CBOs
  const isMakerOrHead = (p) => p.kinds.some((k) => [...MAKER_KINDS, "execution", "sales", "strategy", "head"].includes(k));
  for (const [id, p] of byId) {
    const allowed = headRule(me) ? id === me.id || myTeam(me).includes(id) || heads.includes(id) : isMakerOrHead(p);
    if (!allowed) byId.delete(id);
  }
  const people = [...byId.values()];
  // Open work per person, so the head can pick someone free
  if (people.length) {
    const { data: open } = await db().from("tasks").select("assignee_id").in("status", OPEN_TASK).in("assignee_id", people.map((p) => p.id));
    const load = {};
    for (const t of open || []) load[t.assignee_id] = (load[t.assignee_id] || 0) + 1;
    people.forEach((p) => (p.open = load[p.id] || 0));
  }
  return people.sort((a, b) => a.name.localeCompare(b.name));
}

export async function logTask(taskId, actorId, type, data = {}) {
  await db().from("task_events").insert({ task_id: taskId, actor_id: actorId || null, type, data });
}

/** Phone / desktop notification about a task. */
export function notifyTask(memberIds, task, title, body = "") {
  const what = `${taskKindLabel(task.kind)} · ${task.brand?.name || ""}`.replace(/ · $/, "");
  return pushTo(memberIds, { title: `${title}: ${task.title}`, body: body || what, url: `/tasks/${task.id}`, tag: `task-${task.id}` });
}

/** Counts for the nav badge: my open tasks, the review queue for heads (minus what's still with a team
 * lead), and for a team lead their team's finished work waiting for their check. */
export async function taskBadge(me) {
  const mine = db().from("tasks").select("id", { count: "exact", head: true }).eq("assignee_id", me.id).in("status", OPEN_TASK);
  // The CBO's queue also has the approved work waiting to be shared with the client
  const shares = me.role !== "admin" && reviewRights(me).share;
  const review = canAssignTasks(me) ? db().from("tasks").select("id, status, assignee_id, assigned_by, lead_ok_at").in("status", ["completed", "client_rejected", ...(shares ? ["ready"] : [])]).limit(500) : null;
  const [a, b, queue] = await Promise.all([mine, review, leadTeam(me).length ? leadQueue(me, { count: true }) : 0]);
  if (a.error) return 0; // before migration 009
  // Same as the Tasks page opens on: a head with a team counts their team's work (and what they gave out);
  // admin counts everything
  const team = me.role !== "admin" && headsTeam(me) ? myTeam(me) : null;
  const ours = (t) => t.status === "ready" || !team?.length || team.includes(t.assignee_id) || t.assigned_by === me.id;
  const toCheck = b?.data ? (await withLeadFlags(b.data)).filter((t) => !t.with_lead && ours(t) && !ownInReview(me, t)).length : 0;
  return (a.count || 0) + toCheck + (queue || 0);
}

/** What a team lead's team is working on: their open and in-review tasks (not the finished ones). */
export async function leadTeamTasks(me) {
  const team = leadTeam(me).filter(isUuid);
  if (!team.length) return [];
  const { data, error } = await selectTasks((fields) => db().from("tasks").select(fields).in("assignee_id", team).not("status", "in", "(done)").order("due_at", { ascending: true, nullsFirst: false }).limit(300));
  if (error) return [];
  return withLeadFlags(data || []);
}

/** Everything a team lead's people have (every stage, done too) plus their own — for their Tasks page. */
export async function leadAllTasks(me) {
  const ids = [...leadTeam(me), me.id].filter(isUuid);
  const { data, error } = await selectTasks((fields) => db().from("tasks").select(fields).in("assignee_id", ids).order("due_at", { ascending: true, nullsFirst: false }).limit(1500));
  if (error) return [];
  return withLeadFlags(data || []);
}

/** A team lead's queue: their team's completed work that's waiting for their check (or just how many). */
export async function leadQueue(me, { count = false } = {}) {
  const team = leadTeam(me).filter(isUuid);
  if (!team.length) return count ? 0 : [];
  const { data, error } = await selectTasks((fields) => db().from("tasks").select(count ? "id, status, assignee_id, assigned_by, lead_ok_at" : fields).eq("status", "completed").in("assignee_id", team).limit(300));
  if (error) return count ? 0 : [];
  const mineToCheck = (await withLeadFlags(data || [])).filter((t) => t.with_lead && t.lead_ids.includes(me.id));
  return count ? mineToCheck.length : mineToCheck;
}

/** The current version's deliverable files (signed links) for tasks waiting on review: { taskId: [{ name, href }] }. */
export async function reviewFiles(tasks, statuses = ["completed", "client_rejected"]) {
  const review = tasks.filter((t) => statuses.includes(t.status));
  if (!review.length) return {};
  const { data } = await db().from("task_files").select("*").in("task_id", review.map((t) => t.id)).eq("role", "deliverable").order("created_at");
  const rev = Object.fromEntries(review.map((t) => [t.id, t.revision]));
  const files = (data || []).filter((f) => f.revision === rev[f.task_id]);
  const paths = files.filter((f) => f.storage_path).map((f) => f.storage_path);
  let signed = {};
  if (paths.length) {
    signed = mediaLinks(paths);
  }
  const out = {};
  for (const f of files) {
    const { name, href, thumb, drive } = fileLinks(f, signed);
    (out[f.task_id] ||= []).push({ name, href, thumb, drive: Boolean(drive) });
  }
  return out;
}

/** The event that wrote the task's current "What to change" note (the latest one carrying feedback). */
export const feedbackEvent = (task) => (task.events || []).find((e) => e.data?.feedback && ["send_back", "client_changes", "reassign", "revision"].includes(e.type)) || null;

/** Fix a wrongly sent revision note: admin, the CBOs, and whoever sent it. */
export const canEditFeedback = (me, task) => {
  if (!task?.feedback || !["revision", "assigned", "in_progress"].includes(task.status)) return false;
  if (me.role === "admin" || me.opsHead || (me.groups || []).some((g) => g.kind === "execution")) return true;
  return feedbackEvent(task)?.actor_id === me.id;
};
