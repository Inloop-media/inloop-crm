import "server-only";
// Cover: everything waiting on a person, so the admin can keep it moving when they're on leave or have left.
import { db } from "@/lib/supabase/server";
import { selectTasks, withLeadFlags } from "@/lib/tasks";
import { checkPending } from "@/lib/requirements";
import { CLOSED_STATUSES, OPEN_TASK } from "@/lib/constants";
import { fullName } from "@/lib/format";

export const MOVABLE_TASK = [...OPEN_TASK, "on_hold"];
export const MOVABLE_BRIEF = ["picked_up", "crl_failed"];

/** Who checks each of these finished tasks: whoever passed it on last, else whoever gave it. { taskId: memberId } */
async function reviewers(tasks) {
  const ids = tasks.map((t) => t.id);
  if (!ids.length) return {};
  const { data } = await db().from("task_events").select("task_id, actor_id").in("task_id", ids).eq("type", "edited").eq("data->>forwarded", "true").order("created_at", { ascending: true });
  const last = Object.fromEntries((data || []).map((e) => [e.task_id, e.actor_id]));
  return Object.fromEntries(tasks.map((t) => [t.id, last[t.id] || t.assigned_by]));
}

const rows = (r) => {
  if (r.error) throw new Error(r.error.message);
  return r.data || [];
};

/**
 * [{ id, name, active, tasks, checks, requirements, leads, briefs, total }] — active people, and anyone removed who
 * still has something waiting on them. Most waiting first.
 */
export async function coverPeople() {
  const [members, taskRows, reqs, leads, briefs] = (
    await Promise.all([
      db().from("members").select("id, name, active, role"),
      selectTasks((fields) => db().from("tasks").select(`completed_at, ${fields}`).in("status", [...MOVABLE_TASK, "completed", "client_rejected"]).order("due_at", { ascending: true, nullsFirst: false }).limit(2000)),
      db().from("requirements").select("*, from:members!requirements_from_id_fkey(id, name)").in("status", ["open", "in_progress"]).order("created_at").limit(500),
      db().from("leads").select("id, code, brand, first_name, last_name, status, assigned_to, created_at").not("assigned_to", "is", null).order("created_at", { ascending: false }).limit(1000),
      db().from("proposals").select("lead_id, stage, strategist_id, lead:leads(id, code, brand, first_name, last_name)").in("stage", MOVABLE_BRIEF).not("strategist_id", "is", null).limit(500),
    ])
  ).map(rows);
  const tasks = await withLeadFlags(taskRows);
  const finished = tasks.filter((t) => ["completed", "client_rejected"].includes(t.status));
  const reviewer = await reviewers(finished);

  return members
    .map((m) => {
      const mine = {
        tasks: tasks.filter((t) => t.assignee_id === m.id && MOVABLE_TASK.includes(t.status)),
        checks: finished.filter((t) => (t.with_lead ? t.lead_ids.includes(m.id) : reviewer[t.id] === m.id)),
        requirements: reqs.filter((r) => r.to_id === m.id).map((r) => ({ ...r, to_check: Boolean(checkPending(r)) })),
        leads: leads.filter((l) => l.assigned_to === m.id && !CLOSED_STATUSES.includes(l.status)).map((l) => ({ ...l, title: l.brand || fullName(l) })),
        briefs: briefs.filter((p) => p.strategist_id === m.id).map((p) => ({ ...p, title: p.lead ? p.lead.brand || fullName(p.lead) : "Brief" })),
      };
      return { id: m.id, name: m.name, active: m.active, role: m.role, ...mine, total: Object.values(mine).reduce((n, x) => n + x.length, 0) };
    })
    .filter((m) => m.active || m.total)
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}
