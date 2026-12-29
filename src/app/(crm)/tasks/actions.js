"use server";

import { brandFolders, driveConnection, ensurePath } from "@/lib/drive";
import { MAX_FILE, MAX_FILE_MB } from "@/lib/fileLimit";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireMember } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { getBrand } from "@/lib/brands";
import { pingLive } from "@/lib/live";
import { canAssignTo, canEditFeedback, getTask, logTask, notifyTask, productionPeople, sharerIds, taskAudience, TASK_FIELDS, withLeadFlags } from "@/lib/tasks";
import { BRIEF_MAX, MAKER_STATUS_OPTIONS, OPEN_TASK, PRIORITIES, RAW_WHAT, TASK_KINDS, TASK_STATUSES, taskKindLabel, tooLong } from "@/lib/constants";
import { askTargets, asksOf } from "@/lib/updateAsks";
import { canAskUpdate, canAssignTasks, canPostContent, canReopenTask, canFinish, canReviewTask, canSeeCalendar, isOpsHead, ownInReview, reviewRights } from "@/lib/permissions";
import { postingKit, queuePosting } from "@/lib/posting";
import { campaignOf } from "@/lib/campaigns";
import { closeRequirementFromTask, requirementAudience } from "@/lib/requirements";
import { safeFileName } from "@/lib/fileName";

const str = (v, max = 4000) => String(v ?? "").trim().slice(0, max);
const isUuid = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ""));
const BUCKET = "lead-docs";

/** "2026-11-20" or "2026-11-20T18:00" (India time) → ISO; end of day when no time is given. */
function dueAt(v) {
  const s = str(v, 40);
  if (!s) return null;
  const local = /T\d{2}:\d{2}/.test(s) ? s : `${s}T19:00`;
  const d = new Date(`${local.slice(0, 16)}:00+05:30`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

async function activeMember(id) {
  if (!isUuid(id)) return null;
  const { data } = await db().from("members").select("id, name, active").eq("id", id).maybeSingle();
  return data?.active ? data : null;
}

/**
 * A task handed down a chain — Udit gives it to Krish, Krish passes it to Kumkum: Krish is the "forwarder".
 * He gets it for review (after the team lead); Udit hears when it's finally approved.
 */
async function forwarderOf(taskId) {
  const { data } = await db()
    .from("task_events")
    .select("actor_id")
    .eq("task_id", taskId)
    .eq("type", "edited")
    .eq("data->>forwarded", "true")
    .order("created_at", { ascending: false })
    .limit(1);
  return data?.[0]?.actor_id || null;
}
/** Who checks the finished work: the forwarder if it was passed on, else whoever assigned it. */
async function reviewerOf(task) {
  return (await forwarderOf(task.id)) || task.assigned_by;
}

/** Who approved the work last (it went to the CBO), or null. */
async function approverOf(taskId) {
  const { data } = await db().from("task_events").select("actor_id").eq("task_id", taskId).eq("type", "ready").order("created_at", { ascending: false }).limit(1);
  return data?.[0]?.actor_id || null;
}

async function loadTask(id) {
  if (!isUuid(id)) return null;
  const { data } = await db().from("tasks").select(TASK_FIELDS).eq("id", id).maybeSingle();
  return data;
}

/** now: the task as it is after the change, when its person or status changed (both sides' screens reload). */
function refresh(task, now = null) {
  pingLive("tasks", () => taskAudience(task, now));
  revalidatePath("/tasks");
  revalidatePath(`/tasks/${task.id}`);
  revalidatePath(`/brands/${task.brand_id}`);
  revalidatePath("/brands");
  revalidatePath("/");
}

/**
 * Sent back for changes: a "Revised" folder (then "Revised 2", …) inside the task's work folder on Drive, shown
 * first on the task — so everyone knows which files are the latest to share with the client and post. Older
 * revised folders are marked as old. Nothing happens when the task has no Drive folders.
 */
async function revisedFolder(task, revision, memberId) {
  try {
    const { data: dirs } = await db().from("task_folders").select("id, drive_id, path, note, sort").eq("task_id", task.id).order("sort");
    if (!dirs?.length) return;
    const isRevised = (f) => /(^| \/ )Revised( \d+)?$/.test(f.path);
    const work = dirs.filter((f) => !isRevised(f));
    // The post's folder (Edited for a reel); a shoot's own Raw folder
    const home = (task.kind === "shoot" ? work[0] : work.find((f) => !/ raw$/i.test(f.path))) || work[0];
    if (!home || !(await driveConnection())?.root_id) return;
    const old = dirs.filter(isRevised);
    const n = old.length + 1;
    const made = await ensurePath(task.brand, [...home.path.split(" / ").filter(Boolean), n === 1 ? "Revised" : `Revised ${n}`], memberId);
    if (old.length) await db().from("task_folders").update({ note: "Older revision — don't share or post from here" }).in("id", old.map((f) => f.id));
    await db()
      .from("task_folders")
      .insert({ task_id: task.id, drive_id: made.drive_id, path: made.path, note: `Revision ${revision} — upload the changed files here. Share and post from this folder.`, sort: -n })
      .then(() => {}, () => {});
  } catch (err) {
    console.error("Revised folder failed:", err.message);
  }
}

/* ------------------------------ Heads ------------------------------ */

export async function createTask(brandId, input) {
  const me = await requireMember();
  if (!canAssignTasks(me)) return { ok: false, error: "Only execution heads and admins assign tasks." };
  const brand = await getBrand(brandId);
  if (!brand) return { ok: false, error: "Brand not found." };
  const title = str(input.title, 160);
  if (!title) return { ok: false, error: "Give the task a title." };
  if (tooLong(input.brief)) return { ok: false, error: tooLong(input.brief) };
  const kind = TASK_KINDS.some((k) => k.id === input.kind) ? input.kind : "other";
  const assignee = await activeMember(input.assignee_id);
  if (!assignee) return { ok: false, error: "Pick who does it." };
  if (!(await canAssignTo(me, assignee.id))) return { ok: false, error: "You can give tasks to your own team and to the other managers — not to another manager's team." };
  const due = dueAt(input.due_at);
  if (due === undefined) return { ok: false, error: "The due date isn't valid." };

  const priority = PRIORITIES.some((p) => p.id === input.priority) ? input.priority : "medium";
  const campaign = await campaignOf(brandId, input.campaign_id);
  const row = { brand_id: brandId, title, kind, brief: str(input.brief, BRIEF_MAX), assignee_id: assignee.id, assigned_by: me.id, due_at: due, priority, ...(campaign ? { campaign_id: campaign.id } : {}) };
  let { data: task, error } = await db().from("tasks").insert(row).select(TASK_FIELDS).single();
  if (error && /priority/.test(error.message)) {
    // Before migration 017: save without a priority
    const { priority: _skip, ...rest } = row;
    ({ data: task, error } = await db().from("tasks").insert(rest).select(TASK_FIELDS).single());
  }
  if (error) return { ok: false, error: error.message };
  await logTask(task.id, me.id, "created", { to: assignee.name });
  if (assignee.id !== me.id) after(() => notifyTask([assignee.id], task, priority === "high" ? "🔴 Urgent task assigned" : "New task assigned"));
  refresh(task);
  return { ok: true, id: task.id };
}

/** The Production people (team leads first) — for the "needs raw" part of the New task popup. */
export async function listProductionCrew() {
  await requireMember();
  return productionPeople();
}

/**
 * Ask Production for raw photos / footage for a design or video task. Makes a "shoot" task for the
 * production person (linked to this task); when they submit it, this task's designer / editor is told.
 */
export async function requestRaw(forId, input) {
  const me = await requireMember();
  const task = await loadTask(forId);
  if (!task) return { ok: false, error: "Task not found." };
  // Only whoever gives the task (CBOs, managers, admin) asks Production — when assigning it
  if (!canAssignTasks(me)) return { ok: false, error: "Only managers ask Production for a shoot." };
  if (task.kind === "shoot") return { ok: false, error: "This is already a shoot." };
  const what = RAW_WHAT.some(([id]) => id === input.what) ? input.what : "photos";
  const label = RAW_WHAT.find(([id]) => id === what)[1];
  const crew = await productionPeople();
  const assignee = crew.find((p) => p.id === input.assignee_id);
  if (!assignee) return { ok: false, error: "Pick someone from the Production team." };
  const due = dueAt(input.due_at);
  if (due === undefined) return { ok: false, error: "The due date isn't valid." };
  // Production gets the same brief as the designer / editor (and the post's notes); anything the manager
  // writes for the shoot goes on top
  if (tooLong(input.brief)) return { ok: false, error: tooLong(input.brief) };
  const extra = str(input.brief, BRIEF_MAX);
  const { data: post } = await db().from("calendar_items").select("notes").eq("task_id", task.id).limit(1);
  const postNotes = str(post?.[0]?.notes, 2000);
  const brief = [extra && `For the shoot:\n${extra}`, task.brief && `${extra ? "The post's brief" : "Brief"}:\n${task.brief}`, postNotes && !task.brief.includes(postNotes) && `Notes:\n${postNotes}`].filter(Boolean).join("\n\n");
  if (!brief) return { ok: false, error: "Write what to shoot — the task has no brief to send." };

  const row = {
    brand_id: task.brand_id,
    title: `${label} for “${task.title}”`.slice(0, 160),
    kind: "shoot",
    brief,
    assignee_id: assignee.id,
    assigned_by: me.id,
    due_at: due,
    priority: task.priority || "medium",
    for_task_id: task.id,
  };
  const { data: shoot, error } = await db().from("tasks").insert(row).select(TASK_FIELDS).single();
  if (error) return { ok: false, error: /for_task_id|kind_check|shoot/.test(error.message) ? "Run migration 027_raw_requests.sql in Supabase first." : error.message };
  await Promise.all([logTask(shoot.id, me.id, "created", { to: assignee.name }), logTask(task.id, me.id, "raw_requested", { to: assignee.name, what: label.toLowerCase() })]);
  // Where Production uploads the shoot on Drive: the task's "Raw" folder (e.g. Reel 3 Raw) — made next to
  // its post folder when there isn't one (e.g. "Static Post 4 Raw") — plus any folders the manager picked
  try {
    const { data: dirs } = await db().from("task_folders").select("drive_id, path").eq("task_id", task.id).order("sort");
    let raws = (dirs || []).filter((f) => / raw$/i.test(f.path));
    if (!raws.length && dirs?.length && (await driveConnection())?.root_id) {
      const base = dirs[0].path.split(" / ");
      const name = (base[base.length - 1] || "Shoot").split(" – ")[0];
      const raw = await ensurePath(task.brand, [...base, `${name} Raw`], me.id);
      raws = [raw];
      // The designer / editor sees it on their task too
      await db().from("task_folders").insert({ task_id: task.id, drive_id: raw.drive_id, path: raw.path, note: "Raw from Production", sort: (dirs?.length || 0) + 1 }).then(() => {}, () => {});
    }
    const known = new Map((await brandFolders(task.brand_id)).map((f) => [f.drive_id, f.path]));
    const picked = (Array.isArray(input.folders) ? input.folders : []).filter((f) => known.has(f?.drive_id) && !raws.some((r) => r.drive_id === f.drive_id)).slice(0, 20);
    const rows = [
      ...raws.map((f) => ({ drive_id: f.drive_id, path: f.path, note: "Raw footage / photos from the shoot" })),
      ...picked.map((f) => ({ drive_id: f.drive_id, path: known.get(f.drive_id), note: str(f.note, 300) })),
    ];
    if (rows.length) await db().from("task_folders").insert(rows.map((f, i) => ({ task_id: shoot.id, ...f, sort: i })));
  } catch (err) {
    console.error("Drive folders for the shoot failed:", err.message);
  }
  const maker = task.assignee?.name.split(" ")[0];
  after(async () => {
    if (assignee.id !== me.id) await notifyTask([assignee.id], shoot, "📸 Shoot needed", `${label} for ${maker ? `${maker}'s ` : ""}${taskKindLabel(task.kind).toLowerCase()} · ${task.brand?.name || ""}`);
    if (task.assignee_id && task.assignee_id !== me.id) await notifyTask([task.assignee_id], task, `${label} asked from ${assignee.name.split(" ")[0]}`, "You'll get a ping as soon as they're uploaded.");
    // The designer / editor asked themselves: let whoever gave them the task know
    if (task.assigned_by && task.assigned_by !== me.id && task.assignee_id === me.id) await notifyTask([task.assigned_by], task, `${me.name.split(" ")[0]} asked ${assignee.name.split(" ")[0]} for ${label.toLowerCase()}`, "A shoot task was created for Production.");
  });
  refresh(task);
  refresh(shoot);
  return { ok: true, id: shoot.id };
}

export async function updateTask(id, patch) {
  const me = await requireMember();
  const task = await loadTask(id);
  if (!task || !canAssignTasks(me)) return { ok: false, error: "You can't edit this task." };
  const changes = {};
  // Only what actually changed, so the person doing it is told exactly that
  if ("title" in patch) {
    const t = str(patch.title, 160);
    if (!t) return { ok: false, error: "The task needs a title." };
    if (t !== task.title) changes.title = t;
  }
  if ("brief" in patch && tooLong(patch.brief)) return { ok: false, error: tooLong(patch.brief) };
  if ("brief" in patch && str(patch.brief, BRIEF_MAX) !== (task.brief || "")) changes.brief = str(patch.brief, BRIEF_MAX);
  if ("kind" in patch && patch.kind !== task.kind && TASK_KINDS.some((k) => k.id === patch.kind)) changes.kind = patch.kind;
  if ("priority" in patch && patch.priority !== (task.priority || "medium") && PRIORITIES.some((p) => p.id === patch.priority)) changes.priority = patch.priority;
  if ("campaign_id" in patch && (patch.campaign_id || null) !== (task.campaign_id || null)) {
    const c = await campaignOf(task.brand_id, patch.campaign_id);
    if (patch.campaign_id && !c) return { ok: false, error: "That campaign isn't under this brand." };
    changes.campaign_id = c?.id || null;
  }
  if ("due_at" in patch) {
    const due = dueAt(patch.due_at);
    if (due === undefined) return { ok: false, error: "The due date isn't valid." };
    if ((due || null) !== (task.due_at ? new Date(task.due_at).toISOString() : null)) {
      changes.due_at = due;
      changes.due_soon_notified_at = null;
      changes.overdue_notified_at = null;
    }
  }
  let newAssignee = null;
  if ("assignee_id" in patch && patch.assignee_id !== task.assignee_id) {
    newAssignee = await activeMember(patch.assignee_id);
    if (!newAssignee) return { ok: false, error: "Pick who does it." };
    if (!(await canAssignTo(me, newAssignee.id))) return { ok: false, error: "You can give tasks to your own team and to the other managers — not to another manager's team." };
    changes.assignee_id = newAssignee.id;
  }
  if (!Object.keys(changes).length) return { ok: true };
  changes.updated_at = new Date().toISOString();
  const { error } = await db().from("tasks").update(changes).eq("id", id);
  if (error) return { ok: false, error: /priority/.test(error.message) ? "Priority needs migration 017 — ask the admin to run it." : error.message };
  const fields = Object.keys(changes).filter((k) => !k.endsWith("_at") || k === "due_at");
  // Someone other than the original assigner giving it to their team = passing it on (they'll check it)
  const forwarded = Boolean(newAssignee && task.assigned_by && task.assigned_by !== me.id && newAssignee.id !== me.id);
  await logTask(id, me.id, "edited", { fields, to: newAssignee?.name, ...(forwarded ? { forwarded: true } : {}) });
  const after_ = { ...task, ...changes };
  const first = me.name.split(" ")[0];
  if (newAssignee) {
    if (newAssignee.id !== me.id) after(() => notifyTask([newAssignee.id], after_, "Task assigned to you"));
    // The person it was taken from should know too
    if (task.assignee_id && task.assignee_id !== me.id) after(() => notifyTask([task.assignee_id], after_, "Task moved", `${first} gave it to ${newAssignee.name.split(" ")[0]}`));
    // The person who gave it in the first place knows who is doing it now
    if (forwarded && task.assigned_by !== newAssignee.id) after(() => notifyTask([task.assigned_by], after_, "Task passed on", `${first} gave it to ${newAssignee.name.split(" ")[0]} — ${first} checks it before it comes back to you.`));
  } else if (task.assignee_id && task.assignee_id !== me.id) {
    const LABEL = { title: "title", brief: "brief", kind: "type", priority: "priority", due_at: "due date", campaign_id: "campaign" };
    const what = fields.map((f) => LABEL[f]).filter(Boolean);
    const due = changes.due_at ? ` — now due ${new Date(changes.due_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : "";
    if (what.length) after(() => notifyTask([task.assignee_id], after_, "✏️ Task updated", `${first} changed the ${what.join(", ").replace(/, ([^,]*)$/, " and $1")}${due}`));
  }
  refresh(task, after_);
  return { ok: true };
}

export async function deleteTask(id) {
  const me = await requireMember();
  const task = await loadTask(id);
  if (!task || !canAssignTasks(me)) return { ok: false, error: "You can't delete this task." };
  const { data: files } = await db().from("task_files").select("storage_path").eq("task_id", id);
  const paths = (files || []).map((f) => f.storage_path).filter(Boolean);
  if (paths.length) await db().storage.from(BUCKET).remove(paths);
  await db().from("tasks").delete().eq("id", id);
  refresh(task);
  return { ok: true };
}

/**
 * The head's moves after the employee marks a task Completed, and after the client's answer:
 *   ready          completed → ready: approved, now with the CBO to share with the client
 *   send_back      completed → revision (feedback goes to the employee); ready → revision (the CBO)
 *   share_client   completed / ready → with the client for approval (the CBO)
 *   approve        completed → done (internal work that needs no client approval; not the COO)
 *   client_ok      with client → done (until the client dashboard is live, the team records the answer)
 *   client_changes with client → client asked for changes (feedback)
 *   reassign       client asked for changes / completed → revision, to the same or another person
 * Only the CBO and admin deal with the client (reviewRights in lib/permissions).
 */
export async function reviewTask(id, action, { feedback = "", assignee_id, due_at } = {}) {
  const me = await requireMember();
  const task = await loadTask(id);
  if (task && ownInReview(me, task)) return { ok: false, error: "This is your own work — whoever gave it to you checks it." };
  if (!task || !canReviewTask(me, task) || !canAssignTasks(me)) return { ok: false, error: "Only the execution heads review tasks." };
  const now = new Date().toISOString();
  const note = str(feedback, 4000);
  const from = task.status;
  const rights = reviewRights(me);
  if (["share_client", "client_ok", "client_changes"].includes(action) && !rights.share) return { ok: false, error: "Only the CBO shares work with the client — approve it and it goes to them." };
  if (action === "approve" && !canFinish(rights, task)) return { ok: false, error: "Approve it and send it to the CBO — they share it with the client." };
  let changes;
  let notify = null;
  let alsoNotify = null;
  // A revision can come with a new deadline (empty keeps the old one)
  const revDue = due_at ? dueAt(due_at) : null;
  if (revDue === undefined) return { ok: false, error: "The new deadline isn't valid." };
  const newDue = () => (revDue ? { due_at: revDue, due_soon_notified_at: null, overdue_notified_at: null } : {});
  const clientRevision = () => ({
    status: "revision",
    revision: task.revision + 1,
    feedback: note,
    due_soon_notified_at: null,
    overdue_notified_at: null,
  });

  switch (action) {
    case "send_back":
      if (!["completed", "ready"].includes(from)) return { ok: false, error: "Only completed work can be sent back." };
      if (from === "ready" && !rights.share) return { ok: false, error: "It's approved and with the CBO now — ask them to send it back." };
      if (!note) return { ok: false, error: "Tell them what to change." };
      changes = { ...clientRevision(), ...newDue() };
      notify = { to: [task.assignee_id], title: "Revision needed", body: note.slice(0, 140) };
      // Whoever approved it hears that the CBO wants changes
      if (from === "ready") alsoNotify = { to: [await approverOf(id)].filter((x) => x && x !== me.id && x !== task.assignee_id), title: `↩️ ${me.name.split(" ")[0]} sent it back`, body: note.slice(0, 140) };
      break;
    case "ready":
      // Approved (Krrish) — now the CBO (Udit) shares it with the client by hand, or sends it back
      if (from !== "completed") return { ok: false, error: "Only completed work can be approved." };
      changes = { status: "ready", feedback: "" };
      notify = { to: [task.assignee_id], title: "Approved", body: "Approved — the CBO shares it with the client next." };
      alsoNotify = { to: (await sharerIds()).filter((x) => x !== me.id && x !== task.assignee_id), title: `✅ ${me.name.split(" ")[0]} approved`, body: `${task.brand?.name ? `${task.brand.name} · ` : ""}Share it with the client, or send it back.` };
      break;
    case "share_client":
      // Shared with the client (by hand, on WhatsApp / mail)
      if (!["completed", "ready"].includes(from)) return { ok: false, error: "It has to be finished first." };
      changes = { status: "sent_to_client", feedback: "" };
      break;
    case "approve":
      if (from !== "completed") return { ok: false, error: "Only completed work can be approved." };
      changes = { status: "done", done_at: now, feedback: "" };
      notify = { to: [task.assignee_id], title: "Approved", body: "Nice work — it's done." };
      break;
    case "client_ok":
      if (!["sent_to_client", "ready"].includes(from)) return { ok: false, error: "It isn't with the client." };
      changes = { status: "done", done_at: now, feedback: "" };
      notify = { to: [task.assignee_id], title: "Client approved", body: "The client approved it." };
      break;
    case "client_changes":
      // The client wants changes: straight back to the designer / editor as a revision
      if (!["sent_to_client", "ready"].includes(from)) return { ok: false, error: "It isn't with the client." };
      if (!note) return { ok: false, error: "Write what the client wants changed." };
      changes = { ...clientRevision(), ...newDue() };
      notify = { to: [task.assignee_id], title: "Client wants changes", body: note.slice(0, 140) };
      alsoNotify = { to: [task.assigned_by].filter((x) => x && x !== me.id && x !== task.assignee_id), title: "Client asked for changes", body: note.slice(0, 140) };
      break;
    case "reassign": {
      if (!["client_rejected", "completed"].includes(from)) return { ok: false, error: "Nothing to reassign." };
      const person = await activeMember(assignee_id || task.assignee_id);
      if (!person) return { ok: false, error: "Pick who does the revision." };
      if (person.id !== task.assignee_id && !(await canAssignTo(me, person.id))) return { ok: false, error: "You can give tasks to your own team and to the other managers — not to another manager's team." };
      const due = due_at ? dueAt(due_at) : task.due_at;
      if (due === undefined) return { ok: false, error: "The due date isn't valid." };
      changes = {
        status: "revision",
        revision: task.revision + 1,
        assignee_id: person.id,
        feedback: note || task.feedback,
        due_at: due,
        due_soon_notified_at: null,
        overdue_notified_at: null,
      };
      notify = { to: [person.id], title: person.id === task.assignee_id ? "Revision needed" : "Revision assigned to you", body: (note || task.feedback).slice(0, 140) };
      break;
    }
    default:
      return { ok: false, error: "Unknown action." };
  }

  changes.updated_at = now;
  const { error } = await db().from("tasks").update(changes).eq("id", id).eq("status", from);
  if (error) return { ok: false, error: /status_check/.test(error.message) ? "Run migration 028_ready_for_client.sql in Supabase first." : error.message };
  await logTask(id, me.id, action, { feedback: note || undefined, to: changes.assignee_id && changes.assignee_id !== task.assignee_id ? "new" : undefined, revision: changes.revision });
  if (changes.status === "revision") await revisedFolder(task, changes.revision, me.id);
  // Admin decided before the team lead checked it: the lead should know it isn't waiting on them any more
  if (me.role === "admin" && from === "completed") {
    const [flag] = await withLeadFlags([task]);
    const leads = flag.with_lead ? flag.lead_ids.filter((x) => x !== me.id && !(notify?.to || []).includes(x)) : [];
    if (leads.length) after(() => notifyTask(leads, task, `${me.name.split(" ")[0]} checked it for you`, action === "send_back" || action === "reassign" ? "It went back for changes." : "It's approved — nothing to do."));
  }
  if (notify?.to?.length) after(() => notifyTask(notify.to, task, notify.title, notify.body));
  if (alsoNotify?.to?.length) after(() => notifyTask(alsoNotify.to, task, alsoNotify.title, alsoNotify.body));
  // Passed down a chain (Udit → Krish → Kumkum): once approved, it comes back to whoever gave it first
  const assigner = task.assigned_by;
  if (assigner && assigner !== me.id && assigner !== task.assignee_id && !(alsoNotify?.to || []).includes(assigner) && ["done", "ready", "sent_to_client"].includes(changes.status || "")) {
    const fwd = await forwarderOf(task.id);
    if (fwd && fwd !== assigner) {
      const first = me.name.split(" ")[0];
      const who = task.assignee?.name?.split(" ")[0] || "the work";
      const msg = {
        done: ["✅ Task completed", `${first} approved ${who}'s work — it's done.`],
        ready: ["✅ Task completed", `${first} approved ${who}'s work — ready to share with the client.`],
        sent_to_client: ["Shared with the client", `${first} shared ${who}'s work with the client.`],
      }[changes.status];
      after(() => notifyTask([assigner], task, msg[0], msg[1]));
    }
  }
  // Made from a requirement: once approved, the work goes straight back to whoever asked for it
  if (["done", "ready"].includes(changes.status)) {
    const req = await closeRequirementFromTask({ ...task, ...changes }, me).catch(() => null);
    if (req) {
      revalidatePath("/requirements");
      pingLive("requirements", () => requirementAudience(req));
    }
  }
  // A content-calendar post approved for good goes to the Social Media team to post
  if (changes.status === "done") {
    const posting = await queuePosting(task, me);
    if (posting) refresh(posting);
  }
  refresh(task, { ...task, ...changes });
  return { ok: true };
}

/**
 * Open an approved task again (admin, or the CBO over the person): it goes back to them as a new revision
 * with the reason as what to change, and they're told.
 */
export async function reopenTask(id, reason, due_at = "") {
  const me = await requireMember();
  const task = await loadTask(id);
  if (!task) return { ok: false, error: "Task not found." };
  if (!canReopenTask(me, task)) return { ok: false, error: "Only admin or the co-founder over this team can reopen it." };
  if (task.status !== "done") return { ok: false, error: "Only an approved task can be reopened." };
  const note = str(reason, 4000);
  if (!note) return { ok: false, error: "Say why it's being reopened." };
  const due = due_at ? dueAt(due_at) : null;
  if (due === undefined) return { ok: false, error: "The new deadline isn't valid." };
  const now = new Date().toISOString();
  const revision = task.revision + 1;
  const { error } = await db()
    .from("tasks")
    .update({ status: "revision", revision, feedback: note, done_at: null, lead_ok_at: null, lead_ok_by: null, updated_at: now, due_soon_notified_at: null, overdue_notified_at: null, ...(due ? { due_at: due } : {}) })
    .eq("id", id)
    .eq("status", "done");
  if (error) return { ok: false, error: error.message };
  await logTask(id, me.id, "reopened", { feedback: note, revision });
  await revisedFolder(task, revision, me.id);
  if (task.assignee_id && task.assignee_id !== me.id) after(() => notifyTask([task.assignee_id], task, `↩️ ${me.name.split(" ")[0]} reopened this task`, note.slice(0, 140)));
  refresh(task, { ...task, status: "revision", revision });
  return { ok: true };
}

/* ------------------------------ Campaigns ------------------------------ */

/** A new campaign under a brand: managers, CBOs and admin. */
export async function createCampaign(brandId, input) {
  const me = await requireMember();
  if (!canAssignTasks(me)) return { ok: false, error: "Only managers, co-founders and admin make campaigns." };
  const brand = await getBrand(brandId);
  if (!brand) return { ok: false, error: "Brand not found." };
  const name = str(input?.name, 120);
  if (!name) return { ok: false, error: "Give the campaign a name." };
  const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? v : null);
  const { data, error } = await db().from("campaigns").insert({ brand_id: brandId, name, starts_on: day(input.starts_on), ends_on: day(input.ends_on), created_by: me.id }).select("id").single();
  if (error) return { ok: false, error: /campaigns/.test(error.message) ? "Run migration 049_campaigns.sql in Supabase first." : error.message };
  revalidatePath("/tasks");
  pingLive("tasks");
  return { ok: true, id: data.id };
}

/** Rename a campaign or mark it done / active again. */
export async function updateCampaign(id, patch) {
  const me = await requireMember();
  if (!canAssignTasks(me)) return { ok: false, error: "Only managers, co-founders and admin change campaigns." };
  const changes = {};
  if ("name" in patch) {
    const name = str(patch.name, 120);
    if (!name) return { ok: false, error: "Give the campaign a name." };
    changes.name = name;
  }
  if ("status" in patch && ["active", "done"].includes(patch.status)) changes.status = patch.status;
  if (!Object.keys(changes).length) return { ok: true };
  const { error } = await db().from("campaigns").update(changes).eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/tasks");
  pingLive("tasks");
  return { ok: true };
}

/* ------------------------------ Employee ------------------------------ */

/** The dropdown on the employee's task: To do / In progress / Completed. */
export async function setTaskStatus(id, status) {
  const me = await requireMember();
  const task = await loadTask(id);
  if (!task) return { ok: false, error: "Task not found." };
  const mine = task.assignee_id === me.id;
  if (!mine && !canAssignTasks(me)) return { ok: false, error: "This task isn't yours." };
  if (!MAKER_STATUS_OPTIONS.includes(status) && status !== "revision") return { ok: false, error: "Unknown status." };
  if (!["assigned", "in_progress", "revision", "completed"].includes(task.status)) {
    return { ok: false, error: `It's "${TASK_STATUSES[task.status].label}" — the head moves it from here.` };
  }
  if (status === task.status) return { ok: true };
  if (status === "completed") {
    const { count } = await db()
      .from("task_files")
      .select("id", { count: "exact", head: true })
      .eq("task_id", id)
      .eq("role", "deliverable")
      .eq("revision", task.revision);
    // A note counts too — not every task ends in a file (e.g. "called the vendor, it's sorted")
    const { count: notes } = count
      ? { count }
      : await db().from("task_events").select("id", { count: "exact", head: true }).eq("task_id", id).eq("type", "note").eq("data->>revision", String(task.revision));
    if (!count && !notes) return { ok: false, error: "Upload the file, add a link or write a note before marking it completed." };
  }
  if (task.status === "completed" && !canAssignTasks(me)) return { ok: false, error: "It's with your manager for review now." };
  // A revision stays a revision until it's completed again
  const next = status === "assigned" && task.revision > 0 ? "revision" : status;
  const now = new Date().toISOString();
  const { error } = await db()
    .from("tasks")
    .update({ status: next, updated_at: now, ...(next === "completed" ? { completed_at: now } : {}) })
    .eq("id", id);
  if (error) return { ok: false, error: error.message };
  // Each new submission is checked by the team lead again
  if (next === "completed") await db().from("tasks").update({ lead_ok_at: null, lead_ok_by: null }).eq("id", id).then(() => {}, () => {});
  const [flagged] = next === "completed" ? await withLeadFlags([{ ...task, status: "completed", lead_ok_at: null }]) : [null];
  await logTask(id, me.id, "status", { from: task.status, to: next });
  // Admin submitted it for them
  if (me.role === "admin" && !mine && next === "completed" && task.assignee_id) after(() => notifyTask([task.assignee_id], task, `${me.name.split(" ")[0]} submitted it for you`));
  const main = next === "completed" && task.for_task_id ? await loadTask(task.for_task_id) : null;
  if (flagged?.with_lead) {
    // Their team lead checks it first; the manager hears once it's approved
    const leads = flagged.lead_ids.filter((x) => x !== me.id);
    if (leads.length) after(() => notifyTask(leads, task, `${me.name} completed — check it`, task.revision ? `Revision ${task.revision} · approve it to send it on.` : "Check it and approve to send it to the manager."));
  } else if (next === "completed") {
    const reviewer = await reviewerOf(task);
    if (reviewer && reviewer !== me.id && reviewer !== main?.assignee_id) after(() => notifyTask([reviewer], task, `${me.name} completed`, task.revision ? `Revision ${task.revision} is ready for review.` : "Ready for your review."));
  }
  // A shoot for another task: tell that task's designer / editor the raw files are up
  if (main) {
    await logTask(main.id, me.id, "raw_ready", { title: task.title });
    if (main.assignee_id && main.assignee_id !== me.id) after(() => notifyTask([main.assignee_id], main, "📸 Raw files are ready", `${me.name.split(" ")[0]} uploaded them — open the task and start.`));
    refresh(main);
  }
  refresh(task);
  return { ok: true };
}

/**
 * The team lead's check (e.g. Ananya for the designers): approve → it goes to the manager's "To check";
 * send back → a revision with her feedback.
 */
export async function leadReview(id, action, feedback = "", due_at = "") {
  const me = await requireMember();
  const task = await loadTask(id);
  if (!task) return { ok: false, error: "Task not found." };
  const [t] = await withLeadFlags([task]);
  if (!t.with_lead || !t.lead_ids.includes(me.id)) return { ok: false, error: "This isn't waiting for your check." };
  const now = new Date().toISOString();
  const first = me.name.split(" ")[0];
  if (action === "approve") {
    const { error } = await db().from("tasks").update({ lead_ok_at: now, lead_ok_by: me.id, updated_at: now }).eq("id", id);
    if (error) return { ok: false, error: /lead_ok/.test(error.message) ? "Run migration 036_lead_review.sql in Supabase first." : error.message };
    await logTask(id, me.id, "lead_ok", { revision: task.revision });
    const reviewer = await reviewerOf(task);
    after(async () => {
      if (reviewer && reviewer !== me.id) await notifyTask([reviewer], task, `✅ ${first} checked it`, `${task.assignee?.name?.split(" ")[0] || "The work"} is ready for your review.`);
      if (task.assignee_id && task.assignee_id !== me.id) await notifyTask([task.assignee_id], task, `${first} approved it`, "It's gone to your manager for the final check.");
    });
  } else if (action === "send_back") {
    const note = str(feedback, 4000);
    if (!note) return { ok: false, error: "Tell them what to change." };
    const due = due_at ? dueAt(due_at) : null;
    if (due === undefined) return { ok: false, error: "The new deadline isn't valid." };
    const { error } = await db()
      .from("tasks")
      .update({ status: "revision", revision: task.revision + 1, feedback: note, lead_ok_at: null, lead_ok_by: null, updated_at: now, due_soon_notified_at: null, overdue_notified_at: null, ...(due ? { due_at: due } : {}) })
      .eq("id", id);
    if (error) return { ok: false, error: error.message };
    await logTask(id, me.id, "send_back", { feedback: note, revision: task.revision + 1 });
    await revisedFolder(task, task.revision + 1, me.id);
    if (task.assignee_id && task.assignee_id !== me.id) after(() => notifyTask([task.assignee_id], task, `Revision needed — ${first}`, note.slice(0, 140)));
  } else return { ok: false, error: "Unknown action." };
  refresh(task);
  return { ok: true };
}

/** Admin / CBOs: ask someone on the task for an update. They're told and answer on the task or from their home. */
export async function askUpdate(id, toId, text) {
  const me = await requireMember();
  const task = await loadTask(id);
  if (!task) return { ok: false, error: "Task not found." };
  // A shoot: the designer / editor waiting on it can ask Production too (from their task's Raw card)
  const waiting = task.kind === "shoot" && task.for_task_id ? (await loadTask(task.for_task_id))?.assignee_id === me.id : false;
  if (!canAskUpdate(me) && !(task.kind === "shoot" && canAssignTasks(me)) && !waiting) return { ok: false, error: "Only admin and the co-founders ask for updates." };
  if (task.status === "done") return { ok: false, error: "This task is already done." };
  const to = (await askTargets(task, me.id)).find((t) => t.id === toId);
  if (!to) return { ok: false, error: "Pick who to ask." };
  const q = str(text, 1000);
  if (q.length < 3) return { ok: false, error: "Write what you want to know." };
  await logTask(id, me.id, "ask", { to: to.id, to_name: to.name, text: q });
  after(() => notifyTask([to.id], task, `❓ ${me.name.split(" ")[0]} wants an update`, q.slice(0, 140)));
  refresh(task);
  return { ok: true };
}

/**
 * Production as the middle step: the designer / editor (or a manager) asks for a re-shoot from the main task.
 * The shoot goes back to Production as a revision with the note; a "Revised" Drive folder is made for it.
 */
export async function askReshoot(shootId, text, due_at = "") {
  const me = await requireMember();
  const shoot = await loadTask(shootId);
  if (!shoot || shoot.kind !== "shoot" || !shoot.for_task_id) return { ok: false, error: "Shoot not found." };
  const main = await loadTask(shoot.for_task_id);
  if (!main || (main.assignee_id !== me.id && !canAssignTasks(me))) return { ok: false, error: "Only the person doing the task or a manager can ask for a re-shoot." };
  if (!["completed", "ready", "sent_to_client", "client_rejected", "done"].includes(shoot.status)) return { ok: false, error: "They haven't uploaded yet — ask for an update instead." };
  const note = str(text, 4000);
  if (!note) return { ok: false, error: "Write what to change in the shoot." };
  const due = due_at ? dueAt(due_at) : null;
  if (due === undefined) return { ok: false, error: "The new deadline isn't valid." };
  const now = new Date().toISOString();
  const revision = shoot.revision + 1;
  const { error } = await db()
    .from("tasks")
    .update({ status: "revision", revision, feedback: note, done_at: null, updated_at: now, due_soon_notified_at: null, overdue_notified_at: null, ...(due ? { due_at: due } : {}) })
    .eq("id", shoot.id)
    .eq("status", shoot.status);
  if (error) return { ok: false, error: error.message };
  await db().from("tasks").update({ lead_ok_at: null, lead_ok_by: null }).eq("id", shoot.id).then(() => {}, () => {});
  await Promise.all([logTask(shoot.id, me.id, "send_back", { feedback: note, revision }), logTask(main.id, me.id, "reshoot", { to: shoot.assignee?.name, feedback: note })]);
  await revisedFolder(shoot, revision, me.id);
  const first = me.name.split(" ")[0];
  after(async () => {
    if (shoot.assignee_id && shoot.assignee_id !== me.id) await notifyTask([shoot.assignee_id], shoot, `🎬 Re-shoot asked — ${first}`, note.slice(0, 140));
    if (main.assignee_id && main.assignee_id !== me.id) await notifyTask([main.assignee_id], main, `${first} asked Production for a re-shoot`, note.slice(0, 140));
  });
  refresh(shoot);
  refresh(main);
  return { ok: true };
}

/** The person asked answers; everyone waiting on their answer is told. */
export async function replyUpdate(id, text) {
  const me = await requireMember();
  const task = await loadTask(id);
  if (!task) return { ok: false, error: "Task not found." };
  const answer = str(text, 2000);
  if (!answer) return { ok: false, error: "Write your reply first." };
  const { data: events } = await db().from("task_events").select("id, task_id, type, data, created_at, actor_id").eq("task_id", id).in("type", ["ask", "ask_reply"]).order("created_at", { ascending: false }).limit(200);
  const waiting = asksOf(events || []).filter((a) => a.to === me.id && !a.reply);
  if (!waiting.length) return { ok: false, error: "Nothing is waiting for your reply here." };
  await logTask(id, me.id, "ask_reply", { text: answer });
  const askers = [...new Set(waiting.map((a) => a.by_id))].filter((x) => x && x !== me.id);
  if (askers.length) after(() => notifyTask(askers, task, `💬 ${me.name.split(" ")[0]} replied`, answer.slice(0, 140)));
  refresh(task);
  return { ok: true };
}

/** Upload URL for a deliverable / reference file on a task. */
/** Who may add files to a task: the person doing it, the heads, whoever asked for a shoot, and its team lead (files with their feedback). */
async function canAddFiles(me, task) {
  if (!task) return false;
  if (task.assignee_id === me.id || canAssignTasks(me) || (task.kind === "shoot" && task.assigned_by === me.id)) return true;
  const [flag] = await withLeadFlags([task]);
  return Boolean(flag?.lead_ids?.includes(me.id));
}

export async function startTaskUpload(id, fileName, size) {
  const me = await requireMember();
  const task = await loadTask(id);
  if (!(await canAddFiles(me, task))) return { ok: false, error: "This task isn't yours." };
  if (!(size > 0) || size > MAX_FILE) return { ok: false, error: `Files must be under ${MAX_FILE_MB} MB — add bigger videos as a link.` };
  const safe = safeFileName(fileName);
  const path = `tasks/${task.id}/${Date.now()}-${safe}`;
  const { data, error } = await db().storage.from(BUCKET).createSignedUploadUrl(path);
  if (error) return { ok: false, error: error.message };
  return { ok: true, path: data.path, token: data.token };
}

export async function addTaskFile(id, { path, url, name, size, role = "deliverable" }) {
  const me = await requireMember();
  const task = await loadTask(id);
  if (!(await canAddFiles(me, task))) return { ok: false, error: "This task isn't yours." };
  const row = { task_id: id, revision: task.revision, role: role === "reference" ? "reference" : "deliverable", uploaded_by: me.id };
  if (path) {
    if (!String(path).startsWith(`tasks/${id}/`)) return { ok: false, error: "Upload not recognised." };
    Object.assign(row, { storage_path: path, name: str(name, 200), size: Number(size) || 0 });
  } else {
    const u = str(url, 1000);
    if (!/^https?:\/\/\S+$/i.test(u)) return { ok: false, error: "Paste a full link starting with https://" };
    Object.assign(row, { url: u, name: str(name, 200) || u.replace(/^https?:\/\//, "").slice(0, 80) });
  }
  const { error } = await db().from("task_files").insert(row);
  if (error) return { ok: false, error: error.message };
  await logTask(id, me.id, row.role === "reference" ? "reference" : "file", { name: row.name, revision: task.revision });
  refresh(task);
  return { ok: true };
}

/** A written update on the work — on its own or alongside the files. Saved per version, like files. */
export async function addTaskNote(id, text) {
  const me = await requireMember();
  const task = await loadTask(id);
  if (!task || (task.assignee_id !== me.id && !canAssignTasks(me))) return { ok: false, error: "This task isn't yours." };
  if (["sent_to_client", "done"].includes(task.status)) return { ok: false, error: "This work is already with the client." };
  const body = str(text, 4000);
  if (!body) return { ok: false, error: "Write the note first." };
  await logTask(id, me.id, "note", { text: body, revision: task.revision });
  refresh(task);
  return { ok: true };
}

/** Managers: a note for the person doing the task (instructions, changes), shown in the task's Notes. */
export async function addTaskInstruction(id, text) {
  const me = await requireMember();
  const task = await loadTask(id);
  if (!task || !canAssignTasks(me)) return { ok: false, error: "You can't add notes to this task." };
  if (tooLong(text)) return { ok: false, error: tooLong(text, "note") };
  const body = str(text, BRIEF_MAX);
  if (!body) return { ok: false, error: "Write the note first." };
  await logTask(id, me.id, "instruction", { text: body });
  if (task.assignee_id && task.assignee_id !== me.id) after(() => notifyTask([task.assignee_id], task, "📝 New note on your task", `${me.name.split(" ")[0]}: ${body.slice(0, 120)}`));
  refresh(task);
  return { ok: true };
}

export async function removeTaskFile(fileId) {
  const me = await requireMember();
  if (!isUuid(fileId)) return { ok: false, error: "File not found." };
  const { data: f } = await db().from("task_files").select("id, task_id, storage_path, uploaded_by").eq("id", fileId).maybeSingle();
  if (!f) return { ok: false, error: "File not found." };
  const task = await loadTask(f.task_id);
  if (f.uploaded_by !== me.id && !canAssignTasks(me)) return { ok: false, error: "You can only remove your own files." };
  if (task && ["sent_to_client", "done"].includes(task.status)) return { ok: false, error: "This work is already with the client." };
  if (f.storage_path) await db().storage.from(BUCKET).remove([f.storage_path]);
  await db().from("task_files").delete().eq("id", fileId);
  if (task) refresh(task);
  return { ok: true };
}

/**
 * Pause a task — e.g. to make room for something urgent. The manager or the person doing it can do
 * it; a reason is required. The other side gets a notification.
 */
export async function holdTask(id, reason) {
  const me = await requireMember();
  const task = await loadTask(id);
  if (!task) return { ok: false, error: "Task not found." };
  const mine = task.assignee_id === me.id;
  if (!mine && !canAssignTasks(me)) return { ok: false, error: "This task isn't yours." };
  if (!OPEN_TASK.includes(task.status)) return { ok: false, error: "Only work that's to do or in progress can go on hold." };
  const why = str(reason, 1000);
  if (why.length < 3) return { ok: false, error: "Write why it's going on hold." };
  const now = new Date().toISOString();
  const { error } = await db().from("tasks").update({ status: "on_hold", held_from: task.status, hold_reason: why, held_at: now, held_by: me.id, updated_at: now }).eq("id", id);
  if (error) return { ok: false, error: /on_hold|hold_reason|check/.test(error.message) ? "Run migration 025 in Supabase first." : error.message };
  await logTask(id, me.id, "hold", { reason: why });
  const tell = [mine ? task.assigned_by : task.assignee_id].filter((x) => x && x !== me.id);
  if (tell.length) after(() => notifyTask(tell, task, `⏸ Put on hold by ${me.name.split(" ")[0]}`, why));
  refresh(task);
  return { ok: true };
}

/** Pick it back up: the task returns to where it was before the hold. */
export async function resumeTask(id) {
  const me = await requireMember();
  const task = await loadTask(id);
  if (!task) return { ok: false, error: "Task not found." };
  const mine = task.assignee_id === me.id;
  if (!mine && !canAssignTasks(me)) return { ok: false, error: "This task isn't yours." };
  if (task.status !== "on_hold") return { ok: true };
  const back = OPEN_TASK.includes(task.held_from) ? task.held_from : "assigned";
  const now = new Date().toISOString();
  const { error } = await db().from("tasks").update({ status: back, updated_at: now }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  await logTask(id, me.id, "resume", { to: back });
  const tell = [mine ? task.assigned_by : task.assignee_id].filter((x) => x && x !== me.id);
  if (tell.length) after(() => notifyTask(tell, task, `▶ Back on — ${me.name.split(" ")[0]} resumed it`));
  refresh(task);
  return { ok: true };
}

/* ------------------------------ Posting ------------------------------ */

/** The posting kit for a calendar post: details, final files, caption, and whether it's posted. */
export async function getPostingKit(itemId) {
  const me = await requireMember();
  if (!isUuid(itemId)) return { ok: false, error: "Not found." };
  const kit = await postingKit(itemId);
  if (!kit) return { ok: false, error: "Not found." };
  const mine = kit.posting?.assignee?.id === me.id;
  if (!canSeeCalendar(me) && !canAssignTasks(me) && !mine) return { ok: false, error: "You can't see this post." };
  return { ok: true, kit, canPost: canPostContent(me) || mine, canUndo: canUndoPost(me) };
}

/** Admin and the CBOs (Krrish, Udit) can take a post back. */
const canUndoPost = (me) => me.role === "admin" || isOpsHead(me);

/** Posted it (on Instagram etc.): the calendar post becomes Posted and the posting task is done. The post's link is required. */
export async function markPosted(itemId, url = "") {
  const me = await requireMember();
  const kit = isUuid(itemId) ? await postingKit(itemId) : null;
  if (!kit) return { ok: false, error: "Not found." };
  const mine = kit.posting?.assignee?.id === me.id;
  if (!canPostContent(me) && !mine) return { ok: false, error: "Only the Social Media team marks posts as posted." };
  if (!kit.approved && me.role !== "admin") return { ok: false, error: "The client hasn't approved it yet." };
  const link = str(url, 1000);
  if (!link) return { ok: false, error: "Paste the link of the live post first (Instagram / LinkedIn / YouTube…)." };
  if (!/^https?:\/\/\S+\.\S+$/i.test(link)) return { ok: false, error: "Paste the full post link, starting with https://" };
  const now = new Date().toISOString();
  const { error } = await db().from("calendar_items").update({ status: "posted", posted_at: now, posted_by: me.id, post_url: link, updated_at: now }).eq("id", itemId);
  if (error) return { ok: false, error: /posted_at|posted_by|post_url/.test(error.message) ? "Run migration 029_posting.sql in Supabase first." : error.message };
  if (kit.posting && kit.posting.status !== "done") {
    const posting = await loadTask(kit.posting.id);
    await db().from("tasks").update({ status: "done", done_at: now, updated_at: now }).eq("id", posting.id);
    await logTask(posting.id, me.id, "posted", { url: link || undefined });
    if (posting.assigned_by && posting.assigned_by !== me.id) after(() => notifyTask([posting.assigned_by], posting, "✅ Posted", `${me.name.split(" ")[0]} posted it${link ? " — tap to see the task and the link" : ""}.`));
    refresh(posting);
  }
  pingLive("calendar");
  revalidatePath("/calendar");
  revalidatePath(`/brands/${kit.item.brand_id}`);
  return { ok: true };
}

/**
 * Admin / CBOs: take a post back (wrong post, needs a re-post…) with a reason. The post goes back to waiting and
 * its posting task goes back to the Social Media team (Nilav) as "To do", with the reason, so they post it again.
 */
export async function unmarkPosted(itemId, reason = "") {
  const me = await requireMember();
  if (!canUndoPost(me)) return { ok: false, error: "Only admin and the co-founders can undo a post." };
  const why = str(reason, 1000);
  if (why.length < 3) return { ok: false, error: "Write why it's being undone — the Social Media team sees this." };
  const kit = isUuid(itemId) ? await postingKit(itemId) : null;
  if (!kit) return { ok: false, error: "Not found." };
  const now = new Date().toISOString();
  const { error } = await db().from("calendar_items").update({ status: "planned", posted_at: null, posted_by: null, post_url: "", updated_at: now }).eq("id", itemId);
  if (error) return { ok: false, error: error.message };
  // The posting task: reopen it — or, if it never had one (posted from the calendar), make one now
  let posting = kit.posting ? await loadTask(kit.posting.id) : null;
  if (posting) {
    await db().from("tasks").update({ status: "assigned", done_at: null, updated_at: now }).eq("id", posting.id);
  } else {
    const { data: item } = await db().from("calendar_items").select("task_id").eq("id", itemId).maybeSingle();
    const work = item?.task_id ? await loadTask(item.task_id) : null;
    posting = work ? await queuePosting(work, me) : null;
  }
  if (posting) {
    await logTask(posting.id, me.id, "unposted", { reason: why, url: kit.item.post_url || undefined });
    const to = posting.assignee_id || posting.assignee?.id;
    if (to && to !== me.id) after(() => notifyTask([to], posting, "↩️ Post it again", `${me.name.split(" ")[0]} undid the post: ${why}`));
    refresh(posting);
  }
  pingLive("calendar");
  revalidatePath("/calendar");
  return { ok: true };
}

/** Edit the "What to change" note of a task that's been sent back (a wrong or incomplete revision note). */
export async function editFeedback(id, text) {
  const me = await requireMember();
  const task = await getTask(me, id);
  if (!task) return { ok: false, error: "Task not found." };
  if (!canEditFeedback(me, task)) return { ok: false, error: "Only admin, the co-founders and whoever sent it back can edit this." };
  if (tooLong(text)) return { ok: false, error: tooLong(text, "note") };
  const note = str(text, BRIEF_MAX);
  if (!note) return { ok: false, error: "Write what to change." };
  if (note === task.feedback) return { ok: true };
  const { error } = await db().from("tasks").update({ feedback: note, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  await logTask(id, me.id, "feedback_edited", { from: task.feedback.slice(0, 2000), to: note.slice(0, 2000) });
  if (task.assignee_id && task.assignee_id !== me.id) await notifyTask([task.assignee_id], task, "Changes updated", "The “What to change” note was edited — have a look.");
  refresh(task);
  return { ok: true };
}
