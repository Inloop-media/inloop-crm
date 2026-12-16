// The daily work report. At 8 PM IST (cron /api/cron/report) the day's report is built and saved in
// `daily_reports` (migration 048); after that the day is locked and never rebuilt. Before 8 PM the page shows
// the same report built live. Admin sees everyone; a CBO sees the people in the groups they run.
import { db } from "@/lib/supabase/server";
import { headIdsOf, isOperationsGroup, ownHeadIds, runnersOf, teamLeadIdsOf } from "@/lib/groups";

const IST = 330 * 60 * 1000; // +05:30
export const LOCK_HOUR = 20; // 8 PM IST

/** Today's date in India, as YYYY-MM-DD. */
export const todayIST = (now = Date.now()) => new Date(now + IST).toISOString().slice(0, 10);
/** The moment (ms) a day in India starts, and when its report locks. */
const dayStart = (day) => Date.parse(`${day}T00:00:00+05:30`);
export const lockTime = (day) => dayStart(day) + LOCK_HOUR * 3600e3;
export const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !Number.isNaN(Date.parse(v));

const OPEN = ["assigned", "in_progress", "revision"];
const WITH_MANAGER = ["completed", "client_rejected"];
const APPROVED = ["ready", "sent_to_client", "done"];

const STATUS_WORD = { assigned: "To do", in_progress: "In progress", revision: "Revision", completed: "Sent for review", client_rejected: "Client asked for changes", ready: "Ready for client", sent_to_client: "Shared with client", done: "Approved", on_hold: "On hold" };

/** One task event as a short sentence ("Sent Reel 2 for review"), or "" for ones not worth listing. */
function describe(e, t, nameOf) {
  const name = `"${t.title}"`;
  const d = e.data || {};
  switch (e.type) {
    case "status":
      if (d.to === "in_progress") return d.from === "revision" ? `Started changes on ${name}` : `Started ${name}`;
      if (d.to === "completed") return `Sent ${name} for review`;
      return `Moved ${name} to ${STATUS_WORD[d.to] || d.to}`;
    case "created":
      return `Gave ${name} to ${nameOf[t.assignee_id] || "someone"}`;
    case "file":
      return `Uploaded a file on ${name}`;
    case "hold":
      return `Put ${name} on hold${d.reason ? ` ("${String(d.reason).slice(0, 80)}")` : ""}`;
    case "resume":
      return `Took ${name} off hold`;
    case "send_back":
      return `Sent ${name} back to ${nameOf[t.assignee_id] || "them"} for changes`;
    case "ready":
      return `Passed ${name} as ready for the client`;
    case "share_client":
      return `Shared ${name} with the client`;
    case "approve":
    case "client_ok":
      return `Approved ${name}`;
    case "client_changes":
      return `Logged client changes on ${name}`;
    case "lead_ok":
      return `Checked and passed ${name}`;
    case "posted":
      return `Marked ${name} as posted`;
    case "note":
    case "instruction":
      return `Added a note on ${name}`;
    case "ask":
      return `Asked a question on ${name}`;
    case "ask_reply":
      return `Answered a question on ${name}`;
    case "edited":
      return `Edited ${name}`;
    default:
      return "";
  }
}

/** Build the report for one day (everyone), as it stands at `at` (default: now, or the day's 8 PM if that's earlier). */
export async function buildReport(day, at = Math.min(Date.now(), lockTime(day))) {
  const from = new Date(dayStart(day)).toISOString();
  const to = new Date(at).toISOString();
  const [{ data: people }, { data: groups }, { data: tasks, error }, { data: events }] = await Promise.all([
    db().from("members").select("id, name, role").eq("active", true),
    db().from("groups").select("*, group_members(member_id)"),
    db().from("tasks").select("id, title, kind, status, assignee_id, assigned_by, due_at, completed_at, done_at, hold_reason, held_at, brand:brands(name)").limit(10000),
    db().from("task_events").select("task_id, actor_id, type, data, created_at").gte("created_at", from).lte("created_at", to).limit(20000),
  ]);
  if (error) throw new Error(error.message);

  // Who's who: CBO, manager of a group, team lead, or a member — and the team they're listed under
  const nameOf = Object.fromEntries((people || []).map((p) => [p.id, p.name]));
  const gs = (groups || []).filter((g) => g.kind !== "other");
  const cbos = new Set(gs.filter(isOperationsGroup).flatMap(ownHeadIds));
  const roleOf = (id) => {
    if (cbos.has(id)) return { role: "CBO", team: "CBOs" };
    const heads = gs.filter((g) => !isOperationsGroup(g) && headIdsOf(g).includes(id));
    if (heads.length) return { role: "Manager", team: heads[0].name, of: heads.map((g) => g.name) };
    const leads = gs.filter((g) => teamLeadIdsOf(g).includes(id));
    if (leads.length) return { role: "Team lead", team: leads[0].name, of: leads.map((g) => g.name) };
    const inG = gs.filter((g) => !isOperationsGroup(g) && (g.group_members || []).some((m) => m.member_id === id));
    return { role: "Member", team: inG[0]?.name || "No team", of: inG.map((g) => g.name) };
  };
  // The person who checks their work: team lead, else the group's manager, else its CBO
  const checkersOf = (id) => {
    const inG = gs.filter((g) => !isOperationsGroup(g) && (g.group_members || []).some((m) => m.member_id === id));
    const g = inG[0];
    if (!g) return {};
    const lead = teamLeadIdsOf(g).find((x) => x !== id);
    const head = headIdsOf(g).find((x) => x !== id);
    return { lead: lead ? nameOf[lead] : "", head: head ? nameOf[head] : "", cbo: g.owner_id && g.owner_id !== id ? nameOf[g.owner_id] : "" };
  };

  const brief = (t) => ({
    id: t.id,
    title: t.title,
    brand: t.brand?.name || "",
    status: t.status,
    due_at: t.due_at,
    who: nameOf[t.assignee_id] || "",
    by: nameOf[t.assigned_by] || "",
    ...(WITH_MANAGER.includes(t.status) ? { completed_at: t.completed_at } : {}),
    ...(t.status === "on_hold" ? { hold_reason: t.hold_reason || "", held_at: t.held_at } : {}),
  });
  const inDay = (ts) => ts && ts >= from && ts <= to;
  const touched = {}; // person → task ids they did something on today
  for (const e of events || []) if (e.actor_id) (touched[e.actor_id] ||= new Set()).add(e.task_id);
  const byId = new Map((tasks || []).map((t) => [t.id, t]));
  // What each person did today, in plain words, oldest first
  const did = {};
  for (const e of [...(events || [])].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const t = byId.get(e.task_id);
    const text = t && describe(e, t, nameOf);
    if (e.actor_id && text) (did[e.actor_id] ||= []).push({ at: e.created_at, text, task_id: t.id });
  }

  const rows = (people || [])
    .filter((p) => p.role !== "admin")
    .map((p) => {
      const mine = (tasks || []).filter((t) => t.assignee_id === p.id);
      const late = mine.filter((t) => OPEN.includes(t.status) && t.due_at && Date.parse(t.due_at) < at);
      const list = {
        submitted: mine.filter((t) => inDay(t.completed_at)),
        approved: mine.filter((t) => APPROVED.includes(t.status) && inDay(t.done_at)),
        todo: mine.filter((t) => t.status === "assigned"),
        in_progress: mine.filter((t) => t.status === "in_progress"),
        revision: mine.filter((t) => t.status === "revision"),
        late,
        with_manager: mine.filter((t) => WITH_MANAGER.includes(t.status)),
        on_hold: mine.filter((t) => t.status === "on_hold"),
        // Tasks they gave out that are waiting for them to check
        to_review: (tasks || []).filter((t) => t.assigned_by === p.id && t.assignee_id !== p.id && WITH_MANAGER.includes(t.status)),
        worked: [...(touched[p.id] || [])].map((id) => byId.get(id)).filter(Boolean),
      };
      return {
        id: p.id,
        name: p.name,
        ...roleOf(p.id),
        checkers: checkersOf(p.id),
        activity: did[p.id] || [],
        counts: Object.fromEntries(Object.entries(list).map(([k, v]) => [k, v.length])),
        tasks: Object.fromEntries(Object.entries(list).map(([k, v]) => [k, v.map(brief)])),
      };
    })
    .sort((a, b) => a.team.localeCompare(b.team) || ["CBO", "Manager", "Team lead", "Member"].indexOf(a.role) - ["CBO", "Manager", "Team lead", "Member"].indexOf(b.role) || a.name.localeCompare(b.name));

  // Who each CBO sees: everyone in the groups they run (and themselves)
  const scope = {};
  for (const g of gs) for (const r of runnersOf(g)) (scope[r] ||= new Set([r])) && (g.group_members || []).forEach((m) => scope[r].add(m.member_id));
  return { day, at: to, people: rows, scope: Object.fromEntries(Object.entries(scope).map(([k, v]) => [k, [...v]])) };
}

/** Save the day's report once (later calls keep the first). Returns the saved report. */
export async function lockReport(day) {
  const { data: have } = await db().from("daily_reports").select("data, locked_at").eq("day", day).maybeSingle();
  if (have) return { ...have.data, locked: true, locked_at: have.locked_at };
  const report = await buildReport(day);
  const { error } = await db().from("daily_reports").upsert({ day, data: report }, { onConflict: "day", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  return { ...report, locked: true, locked_at: new Date().toISOString() };
}

/**
 * The report for a day: the saved one if it's locked; today before 8 PM, built live. Past 8 PM with nothing
 * saved yet (the cron hasn't run), it's saved now. A past day with nothing saved → null.
 */
export async function getReport(day) {
  const saved = await db().from("daily_reports").select("data, locked_at").eq("day", day).maybeSingle();
  if (saved.error) return { missingTable: true, ...(await buildReport(day)), live: true };
  if (saved.data) return { ...saved.data.data, locked: true, locked_at: saved.data.locked_at };
  const now = Date.now();
  if (day === todayIST(now)) return now >= lockTime(day) ? lockReport(day) : { ...(await buildReport(day)), live: true };
  return null;
}

/** Only the people this viewer may see. */
export function forViewer(report, me) {
  if (!report || me.role === "admin") return report;
  const allowed = new Set(report.scope?.[me.id] || [me.id]);
  return { ...report, people: report.people.filter((p) => allowed.has(p.id)) };
}
