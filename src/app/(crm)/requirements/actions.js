"use server";

import { revalidatePath } from "next/cache";
import { pingLive } from "@/lib/live";
import { requireMember } from "@/lib/auth";
import { after } from "next/server";
import { db } from "@/lib/supabase/server";
import { pushTo } from "@/lib/push";
import { logTask } from "@/lib/tasks";
import { canAssignTasks } from "@/lib/permissions";
import { createTask } from "@/app/(crm)/tasks/actions";
import { OPEN_REQ, createRequirement, markRequirementSeen, reqRefUploadUrl, reqUploadUrl, requirementAudience, taskStep, updateRequirement } from "@/lib/requirements";

const isUuid = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ""));

export async function addRequirement(input) {
  const me = await requireMember();
  const r = await createRequirement(me, input || {});
  if (r.ok) {
    revalidatePath("/", "layout");
    pingLive("requirements", () => requirementAudience(r.id));
  }
  return r;
}

export async function changeRequirement(id, change) {
  const me = await requireMember();
  if (!isUuid(id)) return { ok: false, error: "Invalid request." };
  if (change?.forward && !isUuid(change.forward)) return { ok: false, error: "Pick someone." };
  const r = await updateRequirement(me, id, change || {});
  if (r.ok) {
    revalidatePath("/", "layout");
    pingLive("requirements", () => requirementAudience(id));
  }
  return r;
}

/** Signed upload URL for a reference document of a requirement that's being written. */
export async function requirementRefUploadUrl(name, size) {
  const me = await requireMember();
  return reqRefUploadUrl(me, name, Number(size) || 0);
}

/** Signed upload URL for a file the receiver sends back with a requirement. */
export async function requirementUploadUrl(id, name, size) {
  const me = await requireMember();
  if (!isUuid(id)) return { ok: false, error: "Invalid request." };
  return reqUploadUrl(me, id, name, Number(size) || 0);
}

/** Opened a requirement: its replies / updates stop counting in the sidebar. */
export async function seenRequirement(id) {
  const me = await requireMember();
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ""))) return { ok: false };
  await markRequirementSeen(me, id).catch(() => {});
  revalidatePath("/requirements");
  return { ok: true };
}

/**
 * The CBO / manager a requirement was sent to hands it to someone in their team as a task. The task carries what
 * was asked and the documents; when they approve the finished task, it goes straight back to whoever asked.
 */
export async function makeRequirementTask(id, input = {}) {
  const me = await requireMember();
  if (!isUuid(id)) return { ok: false, error: "Invalid request." };
  if (!canAssignTasks(me)) return { ok: false, error: "Only managers and CBOs give tasks." };
  const { data: r } = await db().from("requirements").select("*").eq("id", id).maybeSingle();
  if (!r) return { ok: false, error: "Requirement not found." };
  if (r.to_id !== me.id && me.role !== "admin") return { ok: false, error: "Only the person it was sent to can make it a task." };
  if (!OPEN_REQ.includes(r.status)) return { ok: false, error: "This requirement is already closed." };
  const step = taskStep(r);
  if (step) {
    const { data: t } = await db().from("tasks").select("id, status").eq("id", step.task_id).maybeSingle();
    if (t && t.status !== "done") return { ok: false, error: "It's already a task — open it from the history." };
  }
  const { data: asker } = await db().from("members").select("name").eq("id", r.from_id).maybeSingle();
  const extra = String(input.brief || "").trim().slice(0, 4000);
  const brief = [r.details, extra && `From ${me.name.split(" ")[0]}:\n${extra}`, `Asked by ${asker?.name || "a teammate"} as a requirement — when it's approved, it goes back to them.`].filter(Boolean).join("\n\n");
  const made = await createTask(input.brand_id, {
    title: r.title,
    kind: input.kind || "other",
    brief,
    assignee_id: input.assignee_id,
    due_at: input.due_at || r.needed_by || "",
    priority: r.priority,
  });
  if (!made.ok) return made;
  // The requirement's documents go along as the task's references (copied, so either side can remove theirs)
  const docs = (r.history || []).find((h) => h.type === "created")?.files || [];
  for (const f of docs.slice(0, 20)) {
    const safe = String(f.name || "file").slice(0, 120).replace(/[^\w.\-]+/g, "_") || "file";
    const path = `tasks/${made.id}/${Date.now()}-${safe}`;
    const { error } = await db().storage.from("lead-docs").copy(f.path, path);
    if (!error) await db().from("task_files").insert({ task_id: made.id, revision: 0, role: "reference", name: f.name || "file", storage_path: path, size: Number(f.size) || 0, uploaded_by: r.from_id }).then(() => {}, () => {});
  }
  await logTask(made.id, me.id, "from_requirement", { from: asker?.name || "" });
  const now = new Date().toISOString();
  const event = { at: now, by: me.id, type: "task", task_id: made.id, to: input.assignee_id };
  await db().from("requirements").update({ status: "in_progress", updated_at: now, history: [...(r.history || []), event] }).eq("id", id);
  const { data: doer } = await db().from("members").select("name").eq("id", input.assignee_id).maybeSingle();
  if (r.from_id !== me.id)
    after(() => pushTo([r.from_id], { title: `📋 ${me.name.split(" ")[0]} gave your requirement to ${doer?.name?.split(" ")[0] || "the team"}`, body: `${r.title} — you'll get it here once it's approved.`.slice(0, 140), url: `/requirements?open=${id}`, tag: `req-${id}` }));
  revalidatePath("/", "layout");
  pingLive("requirements", () => requirementAudience(id));
  return { ok: true, taskId: made.id };
}
