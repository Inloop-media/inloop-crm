// The daily work report. At midnight IST (cron /api/cron/report, just after 12 AM) the day that ended is built
// and saved in `daily_reports` (migration 048) with everything up to 12 AM; after that the day is locked. Until then
// the page shows the same report built live. (Days saved earlier at 8 PM are rebuilt once, at midnight.) Admin sees everyone; a CBO sees the people in the groups they run.
import { db } from "@/lib/supabase/server";
import { CLOSED_STATUSES, STATUS_NAMES } from "@/lib/constants";
import { headIdsOf, isOperationsGroup, ownHeadIds, runnersOf, teamLeadIdsOf, titleOf } from "@/lib/groups";

const IST = 330 * 60 * 1000; // +05:30
export const LOCK_HOUR = 24; // the end of the day: 12 AM IST

/** Today's date in India, as YYYY-MM-DD. */
export const todayIST = (now = Date.now()) => new Date(now + IST).toISOString().slice(0, 10);
/** The moment (ms) a day in India starts, and when its report locks. */
const dayStart = (day) => Date.parse(`${day}T00:00:00+05:30`);
export const lockTime = (day) => dayStart(day) + LOCK_HOUR * 3600e3;
export const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !Number.isNaN(Date.parse(v));

const OPEN = ["assigned", "in_progress", "revision"];
const WITH_MANAGER = ["completed", "client_rejected"];
const ROLES = ["CGO", "CBO", "COO", "Co-founder", "Manager", "Team lead", "Member"];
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
      return `Approved ${name} — sent to the CBO`;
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

/** Build the report for one day (everyone), as it stands at `at` (default: now, or the day's end at 12 AM if that's earlier). */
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
  const salesData = await loadSales(from, to);

  // Who's who: CBO, manager of a group, team lead, or a member — and the team they're listed under
  const nameOf = Object.fromEntries((people || []).map((p) => [p.id, p.name]));
  const gs = (groups || []).filter((g) => g.kind !== "other");
  const cbos = new Set(gs.filter(isOperationsGroup).flatMap(ownHeadIds));
  const isSalesPerson = (id) => !cbos.has(id) && gs.some((g) => g.kind === "sales" && (g.group_members || []).some((m) => m.member_id === id));
  const roleOf = (id) => {
    if (cbos.has(id)) return { role: titleOf(gs, id) || "Co-founder", team: "Co-founders" };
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
    return { lead: lead ? nameOf[lead] : "", head: head ? nameOf[head] : "", cbo: g.owner_id && g.owner_id !== id ? nameOf[g.owner_id] : "", cboTitle: titleOf(gs, g.owner_id) };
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
        ...(isSalesPerson(p.id) ? { sales: salesFor(p.id, salesData, { from, to, at, nameOf }) } : {}),
        activity: did[p.id] || [],
        counts: Object.fromEntries(Object.entries(list).map(([k, v]) => [k, v.length])),
        tasks: Object.fromEntries(Object.entries(list).map(([k, v]) => [k, v.map(brief)])),
      };
    })
    .sort((a, b) => a.team.localeCompare(b.team) || ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.name.localeCompare(b.name));

  // Who each CBO sees: everyone in the groups they run (and themselves)
  const scope = {};
  for (const g of gs) for (const r of runnersOf(g)) (scope[r] ||= new Set([r])) && (g.group_members || []).forEach((m) => scope[r].add(m.member_id));
  return { day, at: to, people: rows, scope: Object.fromEntries(Object.entries(scope).map(([k, v]) => [k, [...v]])) };
}

/* ------------------------------ Sales ------------------------------ */
// Sales people work on leads, not tasks: their card says how many leads came to them, which ones they worked
// on (and what they did), the meetings they booked, follow-ups, and where their leads stand.

const leadLabel = (l) => [l.brand || [l.first_name, l.last_name].filter(Boolean).join(" ") || "Lead", l.code].filter(Boolean).join(" · ");

async function loadSales(from, to) {
  const [{ data: leads }, { data: events }, { data: meetings }] = await Promise.all([
    db().from("leads").select("id, code, brand, first_name, last_name, status, assigned_to, assigned_at, updated_at, follow_up_at, follow_up_note").not("assigned_to", "is", null).limit(20000),
    db().from("lead_events").select("lead_id, actor_id, type, data, created_at").gte("created_at", from).lte("created_at", to).limit(20000),
    db().from("meetings").select("id, lead_id, kind, starts_at, organizer_id, cancelled_at, created_at").or(`and(created_at.gte.${from},created_at.lte.${to}),and(starts_at.gte.${from},starts_at.lte.${to})`).limit(2000),
  ]);
  return { leads: leads || [], events: events || [], meetings: meetings || [] };
}

function leadAction(e) {
  const d = e.data || {};
  switch (e.type) {
    case "status":
      return `Moved from ${d.from || "?"} to ${d.to}`;
    case "remarks":
      return `Added remarks${d.text ? `: “${String(d.text).slice(0, 90)}”` : ""}`;
    case "contact_added":
      return "Added a contact";
    case "details":
    case "info":
    case "needs":
    case "services":
      return "Updated the lead's details";
    case "meeting":
      return `Booked a ${d.kind === "proposal" ? "proposal" : "discovery"} meeting`;
    case "meeting_cancelled":
      return "Cancelled a meeting";
    case "brief":
      return "Wrote the brief";
    case "created":
      return String(d.source || "").startsWith("sheet") ? "Uploaded from a sheet" : "Added the lead";
    default:
      return "";
  }
}

function salesFor(id, { leads, events, meetings }, { from, to, at }) {
  const mine = leads.filter((l) => l.assigned_to === id);
  const byId = new Map(leads.map((l) => [l.id, l]));
  const inDay = (ts) => ts && ts >= from && ts <= to;
  const open = mine.filter((l) => !CLOSED_STATUSES.includes(l.status));
  const lite = (l) => ({ id: l.id, label: leadLabel(l), status: l.status });

  // What they did, lead by lead (several updates on one lead are kept together)
  const worked = new Map();
  for (const e of [...events].filter((e) => e.actor_id === id).sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const l = byId.get(e.lead_id);
    const what = leadAction(e);
    if (!l || !what || what === "Uploaded from a sheet") continue;
    if (!worked.has(l.id)) worked.set(l.id, { ...lite(l), actions: [] });
    worked.get(l.id).actions.push({ at: e.created_at, what });
  }
  const uploaded = events.filter((e) => e.actor_id === id && e.type === "created" && String(e.data?.source || "").startsWith("sheet")).length;
  const booked = meetings.filter((m) => m.organizer_id === id && inDay(m.created_at) && !m.cancelled_at);
  const happening = meetings.filter((m) => !m.cancelled_at && inDay(m.starts_at) && (m.organizer_id === id || mine.some((l) => l.id === m.lead_id)));
  const meet = (m) => ({ id: m.id, lead_id: m.lead_id, label: byId.get(m.lead_id) ? leadLabel(byId.get(m.lead_id)) : "Lead", kind: m.kind, starts_at: m.starts_at });
  const followDue = open.filter((l) => l.follow_up_at && inDay(l.follow_up_at));
  const followMissed = open.filter((l) => l.follow_up_at && l.follow_up_at < from);
  const quiet = open.filter((l) => Date.parse(l.updated_at || l.assigned_at || 0) < at - 3 * 864e5);
  const stages = STATUS_NAMES.filter((s) => !CLOSED_STATUSES.includes(s)).map((s) => [s, open.filter((l) => l.status === s).length]).filter(([, n]) => n);

  return {
    assigned: mine.filter((l) => inDay(l.assigned_at)).map(lite),
    worked: [...worked.values()],
    moved: events.filter((e) => e.actor_id === id && e.type === "status").length,
    uploaded,
    booked: booked.map(meet),
    happening: happening.map(meet),
    follow_due: followDue.map((l) => ({ ...lite(l), at: l.follow_up_at, note: l.follow_up_note || "" })),
    follow_missed: followMissed.map((l) => ({ ...lite(l), at: l.follow_up_at, note: l.follow_up_note || "" })),
    quiet: quiet.map((l) => ({ ...lite(l), since: l.updated_at || l.assigned_at })),
    untouched: open.filter((l) => l.status === "New Lead").length,
    open: open.length,
    stages,
    won: events.filter((e) => e.actor_id === id && e.type === "status" && e.data?.to === "Won").length,
  };
}

/** Save the day's report once (later calls keep the first). Returns the saved report. */
export async function lockReport(day) {
  const { data: have } = await db().from("daily_reports").select("data, locked_at").eq("day", day).maybeSingle();
  // Saved after the day ended: final. Saved before (the old 8 PM lock): built again with the whole day.
  if (have && Date.parse(have.locked_at) >= lockTime(day)) return { ...have.data, locked: true, locked_at: have.locked_at };
  if (Date.now() < lockTime(day)) return { ...(await buildReport(day)), live: true };
  if (have && Date.now() - lockTime(day) > 2 * 3600e3) return { ...have.data, locked: true, locked_at: have.locked_at };
  const report = await buildReport(day);
  const locked_at = new Date().toISOString();
  const { error } = await db().from("daily_reports").upsert({ day, data: report, locked_at }, { onConflict: "day" });
  if (error) throw new Error(error.message);
  return { ...report, locked: true, locked_at };
}

/**
 * The report for a day: the saved one once the day has ended; today, built live till 12 AM. Just after midnight
 * with nothing final saved yet (the cron hasn't run), it's saved now. An older day with nothing saved → its old
 * 8 PM copy if there is one (saved before the switch to midnight), else null.
 */
export async function getReport(day) {
  const saved = await db().from("daily_reports").select("data, locked_at").eq("day", day).maybeSingle();
  if (saved.error) return { missingTable: true, ...(await buildReport(day)), live: true };
  const now = Date.now();
  const final = saved.data && Date.parse(saved.data.locked_at) >= lockTime(day);
  if (final) return { ...saved.data.data, locked: true, locked_at: saved.data.locked_at };
  if (now < lockTime(day)) return day === todayIST(now) ? { ...(await buildReport(day)), live: true } : null;
  // The day just ended (the cron hasn't run yet): save it now. Only right after midnight — tasks are read as they
  // are now, so a day rebuilt much later would show later work.
  if (now - lockTime(day) < 2 * 3600e3) return lockReport(day);
  return saved.data ? { ...saved.data.data, locked: true, locked_at: saved.data.locked_at } : null;
}

/** Only the people this viewer may see. */
export function forViewer(report, me) {
  if (!report || me.role === "admin") return report;
  const allowed = new Set(report.scope?.[me.id] || [me.id]);
  return { ...report, people: report.people.filter((p) => allowed.has(p.id)) };
}

/**
 * Every saved day of a month (YYYY-MM), oldest first: [{ day, data }]. Today isn't saved until 12 AM.
 * Sales people's past days that were never saved are rebuilt from lead history (marked rebuilt: true).
 */
export async function getMonth(month) {
  const from = `${month}-01`;
  const next = new Date(Date.parse(`${from}T00:00:00Z`) + 32 * 864e5).toISOString().slice(0, 7);
  const { data, error } = await db().from("daily_reports").select("day, data").gte("day", from).lt("day", `${next}-01`).order("day");
  const saved = error ? [] : data || [];
  const rebuilt = await salesHistory(month, new Set(saved.map((d) => d.day)));
  const days = [...saved, ...rebuilt].sort((a, b) => a.day.localeCompare(b.day));
  return { days, rebuilt: rebuilt.length, ...(error ? { missingTable: true } : {}) };
}

// Reports started in Dec 2026; days before that aren't rebuilt (they'd all look like quiet days).
const HISTORY_FROM = "2026-12-01";

/**
 * Sales days rebuilt from what the CRM recorded: leads assigned, leads worked on (any update), meetings booked.
 * Only past working days (not Sundays) that have no saved report. Follow-ups missed can't be known after the
 * fact, so they're left at 0. Shaped like a saved report so the month view adds it up the same way.
 */
async function salesHistory(month, savedDays) {
  const today = todayIST();
  const days = [];
  for (let d = `${month}-01`; d.startsWith(month) && d < today; d = new Date(Date.parse(`${d}T12:00:00Z`) + 864e5).toISOString().slice(0, 10)) {
    if (d >= HISTORY_FROM && !savedDays.has(d) && new Date(`${d}T12:00:00Z`).getUTCDay() !== 0) days.push(d);
  }
  if (!days.length) return [];
  const [{ data: people }, { data: groups }] = await Promise.all([
    db().from("members").select("id, name").eq("active", true),
    db().from("groups").select("*, group_members(member_id)"),
  ]);
  const gs = (groups || []).filter((g) => g.kind !== "other");
  const cbos = new Set(gs.filter(isOperationsGroup).flatMap(ownHeadIds));
  const sales = gs.filter((g) => g.kind === "sales");
  const team = (people || []).flatMap((p) => {
    const g = sales.find((g) => (g.group_members || []).some((m) => m.member_id === p.id));
    if (!g || cbos.has(p.id)) return [];
    const role = headIdsOf(g).includes(p.id) ? "Manager" : teamLeadIdsOf(g).includes(p.id) ? "Team lead" : "Member";
    return [{ id: p.id, name: p.name, role, team: g.name }];
  });
  if (!team.length) return [];
  const scope = {};
  for (const g of gs) for (const r of runnersOf(g)) (scope[r] ||= new Set([r])) && (g.group_members || []).forEach((m) => scope[r].add(m.member_id));

  const start = new Date(dayStart(days[0])).toISOString();
  const end = new Date(dayStart(days.at(-1)) + 864e5).toISOString();
  const { leads, events, meetings } = await loadSales(start, end);
  const ist = (ts) => todayIST(Date.parse(ts));
  const ids = (list) => [...new Set(list)].map((id) => ({ id }));
  return days.map((day) => ({
    day,
    rebuilt: true,
    data: {
      day,
      rebuilt: true,
      scope: Object.fromEntries(Object.entries(scope).map(([k, v]) => [k, [...v]])),
      people: team.map((p) => ({
        ...p,
        counts: {},
        activity: [],
        sales: {
          assigned: ids(leads.filter((l) => l.assigned_to === p.id && l.assigned_at && ist(l.assigned_at) === day).map((l) => l.id)),
          worked: ids(events.filter((e) => e.actor_id === p.id && ist(e.created_at) === day && leadAction(e) && leadAction(e) !== "Uploaded from a sheet").map((e) => e.lead_id)),
          booked: meetings.filter((m) => m.organizer_id === p.id && !m.cancelled_at && ist(m.created_at) === day),
          follow_missed: [],
        },
      })),
    },
  }));
}
