"use server";
// Admin moves what's waiting on someone (on leave, unavailable, removed) to someone else, several at once.
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { pingLive } from "@/lib/live";
import { requireMember } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { pushTo } from "@/lib/push";
import { logTask, taskAudience } from "@/lib/tasks";
import { addEvents, listAssignees } from "@/lib/leads";
import { strategyPeople } from "@/lib/calendarPick";
import { isAdmin } from "@/lib/permissions";
import { MOVABLE_BRIEF, MOVABLE_TASK } from "@/lib/cover";

const isUuid = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ""));
const first = (n) => String(n || "").split(" ")[0];
const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** kind: "tasks" | "leads" | "briefs". Only items still with `fromId` are moved. */
export async function moveWork(kind, fromId, ids, toId) {
  const me = await requireMember();
  if (!isAdmin(me)) return { ok: false, error: "Only admin moves other people's work." };
  const list = [...new Set((Array.isArray(ids) ? ids : []).filter(isUuid))].slice(0, 300);
  if (!isUuid(fromId) || !list.length) return { ok: false, error: "Pick what to move." };
  if (!isUuid(toId) || toId === fromId) return { ok: false, error: "Pick who gets it." };
  const { data: people } = await db().from("members").select("id, name, active").in("id", [fromId, toId]);
  const from = people?.find((p) => p.id === fromId);
  const to = people?.find((p) => p.id === toId);
  if (!from || !to?.active) return { ok: false, error: "Pick who gets it." };
  const now = new Date().toISOString();
  let moved = 0;

  if (kind === "tasks") {
    // Who checks the work stays the same — only the person doing it changes
    const { data, error } = await db()
      .from("tasks")
      .update({ assignee_id: to.id, due_soon_notified_at: null, overdue_notified_at: null, updated_at: now })
      .in("id", list)
      .eq("assignee_id", from.id)
      .in("status", MOVABLE_TASK)
      .select("id, assigned_by, brand_id");
    if (error) return { ok: false, error: error.message };
    moved = data.length;
    await Promise.all(data.map((t) => logTask(t.id, me.id, "edited", { fields: ["assignee_id"], to: to.name })));
    const givers = [...new Set(data.map((t) => t.assigned_by))].filter((x) => x && ![me.id, from.id, to.id].includes(x));
    if (moved)
      after(async () => {
        await pushTo([to.id].filter((x) => x !== me.id), { title: `${many(moved, "task")} moved to you`, body: `From ${from.name} — ${first(me.name)} moved ${moved === 1 ? "it" : "them"}.`, url: "/tasks", tag: "cover" });
        await pushTo([from.id, ...givers], { title: `${many(moved, "task")} moved to ${first(to.name)}`, body: `${first(me.name)} moved ${moved === 1 ? "it" : "them"} from ${first(from.name)}.`, url: "/tasks", tag: "cover" });
      });
    if (moved) pingLive("tasks", () => taskAudience(...data.map((t) => ({ ...t, assignee_id: to.id })), { assignee_id: from.id }));
  } else if (kind === "leads") {
    if (!(await listAssignees()).some((m) => m.id === to.id)) return { ok: false, error: "Leads can only go to active members of a sales group." };
    const { data, error } = await db().from("leads").update({ assigned_to: to.id, assigned_at: now, updated_at: now }).in("id", list).eq("assigned_to", from.id).select("id");
    if (error) return { ok: false, error: error.message };
    moved = data.length;
    await Promise.all(data.map((l) => addEvents(l.id, me.id, [{ type: "assigned", data: { to: to.name } }])));
    if (moved) after(() => pushTo([to.id].filter((x) => x !== me.id), { title: `${many(moved, "lead")} assigned to you`, body: `From ${from.name}.`, url: "/leads", tag: "cover-leads" }));
    pingLive("leads");
  } else if (kind === "briefs") {
    const { leads, members } = await strategyPeople();
    if (![...leads, ...members.map((m) => m.id)].includes(to.id)) return { ok: false, error: "Briefs go to a creative strategist." };
    const { data, error } = await db().from("proposals").update({ strategist_id: to.id, updated_at: now }).in("lead_id", list).eq("strategist_id", from.id).in("stage", MOVABLE_BRIEF).select("lead_id");
    if (error) return { ok: false, error: error.message };
    moved = data.length;
    await Promise.all(data.map((p) => addEvents(p.lead_id, me.id, [{ type: "proposal_picked", data: { to: to.name } }])));
    if (moved) after(() => pushTo([to.id].filter((x) => x !== me.id), { title: `${many(moved, "brief")} moved to you`, body: `From ${from.name}.`, url: "/briefs", tag: "cover-briefs" }));
    pingLive("proposals");
  } else return { ok: false, error: "Unknown." };

  if (!moved) return { ok: false, error: "Nothing was moved — it's already with someone else. Refresh the page." };
  revalidatePath("/", "layout");
  return { ok: true, moved };
}
