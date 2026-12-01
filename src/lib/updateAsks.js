import "server-only";
// "Ask for an update": admin and the CBOs ask someone on a task why it hasn't started, when it'll be done… The
// person is told and answers on the task (or from their home). Kept in the task's history (task_events):
//   ask { to, to_name, text }  →  ask_reply { text } by that person. A reply answers everything asked from them
//   on that task before it.
import { db } from "@/lib/supabase/server";
import { leadsByMember, withLeadFlags } from "@/lib/tasks";

const DAY = 864e5;

/** Asks in a task's events (any order), newest first: [{ id, by, by_id, to, to_name, text, at, reply }]. */
export function asksOf(events) {
  const replies = events.filter((e) => e.type === "ask_reply");
  return events
    .filter((e) => e.type === "ask")
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((e) => {
      const answer = replies.filter((r) => r.actor_id === e.data?.to && r.created_at > e.created_at).sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
      return {
        id: e.id,
        task_id: e.task_id,
        by: e.actor?.name || "",
        by_id: e.actor_id,
        to: e.data?.to,
        to_name: e.data?.to_name || "",
        text: e.data?.text || "",
        at: e.created_at,
        reply: answer ? { text: answer.data?.text || "", at: answer.created_at } : null,
      };
    });
}

/** Who can be asked on a task: who's doing it, the team lead checking it, who gave it. The one it's with comes first. */
export async function askTargets(task, meId) {
  const [t] = await withLeadFlags([task]);
  const doing = [t.assignee_id];
  const leads = t.with_lead ? t.lead_ids : [];
  const giver = [t.assigned_by];
  const order = t.with_lead ? [...leads, ...doing, ...giver] : t.status === "completed" || t.status === "client_rejected" ? [...giver, ...doing] : [...doing, ...giver];
  const ids = [...new Set(order)].filter((x) => x && x !== meId);
  if (!ids.length) return [];
  const { data } = await db().from("members").select("id, name, active").in("id", ids);
  const byId = Object.fromEntries((data || []).filter((m) => m.active).map((m) => [m.id, m]));
  const role = (id) => (id === t.assignee_id ? "doing it" : leads.includes(id) ? "team lead" : "gave it");
  return ids.filter((id) => byId[id]).map((id) => ({ id, name: byId[id].name, role: role(id) }));
}

/** Is this person still on the task (so an old question to them still makes sense)? */
const involved = (t, id, leads) => t.assignee_id === id || t.assigned_by === id || (leads[t.assignee_id] || []).includes(id);

/**
 * { forMe, byMe } — what people are waiting to hear from me (one per task, newest question), and what I asked in
 * the last week with the answers. Finished tasks are left out of forMe.
 */
export async function updateRequests(me, { asker = false } = {}) {
  const since = (days) => new Date(Date.now() - days * DAY).toISOString();
  const fields = "id, task_id, type, data, created_at, actor_id, actor:members(name)";
  const [toMe, mine] = await Promise.all([
    db().from("task_events").select(fields).eq("type", "ask").eq("data->>to", me.id).gte("created_at", since(60)).order("created_at", { ascending: false }).limit(100),
    asker ? db().from("task_events").select(fields).eq("type", "ask").eq("actor_id", me.id).gte("created_at", since(7)).order("created_at", { ascending: false }).limit(60) : { data: [] },
  ]);
  const asks = [...(toMe.data || []), ...(mine.data || [])];
  if (!asks.length) return { forMe: [], byMe: [] };
  const ids = [...new Set(asks.map((a) => a.task_id))];
  const [{ data: replies }, { data: tasks }, leads] = await Promise.all([
    db().from("task_events").select(fields).eq("type", "ask_reply").in("task_id", ids).order("created_at", { ascending: false }).limit(500),
    db().from("tasks").select("id, title, status, assignee_id, assigned_by, brand:brands(name)").in("id", ids),
    leadsByMember(),
  ]);
  const task = Object.fromEntries((tasks || []).map((t) => [t.id, t]));
  const build = (list) => {
    const seen = new Set();
    const out = [];
    for (const a of list) {
      const t = task[a.task_id];
      if (!t) continue;
      const key = `${a.task_id}-${a.data?.to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const [ask] = asksOf([a, ...(replies || []).filter((r) => r.task_id === a.task_id)]);
      out.push({ ...ask, title: t.title, brand: t.brand?.name || "", done: t.status === "done", current: involved(t, ask.to, leads) });
    }
    return out;
  };
  return {
    forMe: build(toMe.data || []).filter((a) => !a.reply && !a.done && a.current),
    // Not answered yet first, then the newest answers; ones that no longer matter drop off
    byMe: build(mine.data || [])
      .filter((a) => a.reply || (!a.done && a.current))
      .sort((a, b) => Number(Boolean(a.reply)) - Number(Boolean(b.reply)) || b.at.localeCompare(a.at))
      .slice(0, 8),
  };
}
