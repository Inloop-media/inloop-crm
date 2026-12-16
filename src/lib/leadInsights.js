import "server-only";
// The sales view of leads: stage groups, follow-up buckets, each lead's last interaction, and each person's numbers.
import { db } from "@/lib/supabase/server";

export const STAGE_GROUPS = [
  { id: "new", label: "New", statuses: ["New Lead"] },
  { id: "talks", label: "In talks", statuses: ["First Call / Touchbase", "Follow-up Scheduled", "DNP", "Discovery Call"] },
  { id: "proposal", label: "Proposal", statuses: ["Proposal Meeting Scheduled", "Negotiation", "Waiting Client Decision"] },
  { id: "won", label: "Won", statuses: ["Won"] },
  { id: "closed", label: "Lost / closed", statuses: ["Lost", "No Response", "On Hold"] },
];

const IST = "Asia/Kolkata";
const dayEnd = (offsetDays = 0) => {
  const d = new Date(`${new Date().toLocaleDateString("en-CA", { timeZone: IST })}T23:59:59.999+05:30`);
  return d.getTime() + offsetDays * 864e5;
};

export const FOLLOW_BUCKETS = [
  { id: "late", label: "Overdue" },
  { id: "today", label: "Today" },
  { id: "week", label: "Next 7 days" },
  { id: "none", label: "No follow-up set" },
];

/** Which follow-up bucket an open lead is in (closed / won leads aren't followed up). */
export function followBucket(lead, now = Date.now()) {
  if (["Won", "Lost", "No Response"].includes(lead.status)) return null;
  if (!lead.follow_up_at) return "none";
  const t = new Date(lead.follow_up_at).getTime();
  if (t < now) return "late";
  if (t <= dayEnd(0)) return "today";
  if (t <= dayEnd(7)) return "week";
  return "later";
}

// What counts as someone working the lead (not the system or the proposal team's steps)
const TOUCH = ["status", "remarks", "meeting", "email_sent", "contact_added", "brief", "details", "info", "assigned", "follow_up"];

/** Each lead's last interaction: { [leadId]: { at, type, by } }. */
export async function lastTouches(ids) {
  if (!ids.length) return {};
  const { data } = await db().from("lead_events").select("lead_id, type, created_at, actor:members(name)").in("lead_id", ids).in("type", TOUCH).order("created_at", { ascending: false }).limit(5000);
  const out = {};
  for (const e of data || []) if (!out[e.lead_id]) out[e.lead_id] = { at: e.created_at, type: e.type, by: e.actor?.name || "" };
  return out;
}

export const PERIODS = [
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "last", label: "Last month" },
  { id: "all", label: "All time" },
];

/** Start and end (ms) of a period, in India time. */
export function periodRange(id) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: IST });
  const [y, m] = today.split("-").map(Number);
  const at = (s) => new Date(`${s}T00:00:00+05:30`).getTime();
  const pad = (n) => String(n).padStart(2, "0");
  if (id === "week") {
    const dow = new Date(`${today}T12:00:00+05:30`).getUTCDay(); // 0 = Sunday
    return [at(today) - ((dow + 6) % 7) * 864e5, Infinity];
  }
  if (id === "last") {
    const ly = m === 1 ? y - 1 : y;
    const lm = m === 1 ? 12 : m - 1;
    return [at(`${ly}-${pad(lm)}-01`), at(`${y}-${pad(m)}-01`)];
  }
  if (id === "all") return [0, Infinity];
  return [at(`${y}-${pad(m)}-01`), Infinity];
}

/**
 * Each person's numbers for a period: generated (leads they added), allocated (leads given to them),
 * followed up (leads they worked on), converted (their leads marked Won), closed (their leads marked Lost / No response),
 * plus what's open and overdue right now. people: [{ id, name }], leads: the leads you can see.
 */
export async function scoreboard(people, leads, period) {
  const [from, to] = periodRange(period);
  const inRange = (d) => {
    const t = new Date(d).getTime();
    return t >= from && t < to;
  };
  const ids = leads.map((l) => l.id);
  const { data: events } = ids.length
    ? await db()
        .from("lead_events")
        .select("lead_id, actor_id, type, data, created_at")
        .in("lead_id", ids)
        .gte("created_at", new Date(from).toISOString())
        .limit(20000)
    : { data: [] };
  const evs = (events || []).filter((e) => inRange(e.created_at));
  const owner = new Map(leads.map((l) => [l.id, l.assigned_to]));
  const now = Date.now();
  return people.map((p) => {
    const mine = leads.filter((l) => l.assigned_to === p.id);
    const touched = new Set(evs.filter((e) => e.actor_id === p.id && TOUCH.includes(e.type)).map((e) => e.lead_id));
    const statusTo = (names) => new Set(evs.filter((e) => e.type === "status" && names.includes(e.data?.to) && owner.get(e.lead_id) === p.id).map((e) => e.lead_id)).size;
    return {
      id: p.id,
      name: p.name,
      generated: new Set(evs.filter((e) => e.type === "created" && e.actor_id === p.id).map((e) => e.lead_id)).size,
      allocated: mine.filter((l) => l.assigned_at && inRange(l.assigned_at)).length,
      followed: touched.size,
      converted: statusTo(["Won"]),
      closed: statusTo(["Lost", "No Response"]),
      open: mine.filter((l) => !["Won", "Lost", "No Response"].includes(l.status)).length,
      overdue: mine.filter((l) => followBucket(l, now) === "late").length,
    };
  });
}
