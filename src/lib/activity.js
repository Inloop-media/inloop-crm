import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/supabase/server";
import { isAdmin, myTeam } from "@/lib/permissions";
import { addDays, istDay, shiftEnd } from "@/lib/activityRules";

// Work activity (trial): the day's app and website totals from people's laptops. See migration 053 for what is kept.
// People see their own; whoever heads a group sees the people in it; admins see everyone in the trial.

const KEEP_DAYS = 90;
const missing = (e) => e?.code === "PGRST205" || e?.code === "42P01"; // before migration 053

export const hashCode = (code) => createHash("sha256").update(String(code)).digest("hex");
export const newCode = () => `loop_${randomBytes(24).toString("base64url")}`;

/** Ids of the people in the trial. Asked by the sidebar on every click, so it's kept for 5 minutes. */
export const trialIds = unstable_cache(
  async () => {
    const { data, error } = await db().from("activity_people").select("member_id");
    if (error && !missing(error)) throw new Error(error.message);
    return (data || []).map((r) => r.member_id);
  },
  ["activity-people-v1"],
  { tags: ["activity"], revalidate: 300 }
);

export const canSeeActivityOf = (me, id) => isAdmin(me) || id === me.id || myTeam(me).includes(id);

export async function trialPeople() {
  const { data, error } = await db().from("activity_people").select("member_id, agreed_at, last_seen_at, added_at");
  if (missing(error)) return { people: [], missing: true };
  if (error) throw new Error(error.message);
  return { people: data };
}

/** Every clock-in between two days, earliest first. */
export async function shiftsOf(id, from, to) {
  const { data, error } = await db().from("activity_shifts").select("id, day, in_at, out_at").eq("member_id", id).gte("day", from).lte("day", to).order("in_at");
  if (missing(error)) return []; // before migration 054
  if (error) throw new Error(error.message);
  return data;
}

/** The button in the top bar: null when this person hasn't agreed to the trial, else { since, until } ({} when not clocked in). */
export async function myClock(id) {
  const today = istDay();
  const [{ data: person }, shifts] = await Promise.all([db().from("activity_people").select("agreed_at").eq("member_id", id).maybeSingle(), shiftsOf(id, addDays(today, -1), today)]);
  if (!person?.agreed_at) return null;
  const open = shifts.find((s) => !s.out_at && shiftEnd(s) > Date.now());
  return open ? { since: open.in_at, until: new Date(shiftEnd(open)).toISOString() } : {};
}

/** Every department that has work of its own to rate (not the CBO group or bot groups). */
export async function activityTeams() {
  const { data, error } = await db().from("groups").select("id, name, kind").order("name");
  if (error) throw new Error(error.message);
  return data.filter((g) => !["execution", "other"].includes(g.kind));
}

export async function activityRules() {
  const { data, error } = await db().from("activity_rules").select("kind, name, team, rating").limit(1000);
  if (error) throw new Error(error.message);
  return data;
}

/** Day rows between two days. Names of apps are only read for one person at a time: the list on the left needs just the sums. */
export async function activityDays(ids, from, to, { items = false } = {}) {
  if (!ids.length) return [];
  const { data, error } = await db()
    .from("activity_days")
    .select(`member_id, day, active_s, total_s, first_at, last_at, updated_at${items ? ", items" : ""}`)
    .in("member_id", ids)
    .gte("day", from)
    .lte("day", to)
    .order("day");
  if (error) throw new Error(error.message);
  return data;
}

export async function awayDays(id, from, to) {
  const { data, error } = await db().from("activity_away").select("day, reason").eq("member_id", id).gte("day", from).lte("day", to);
  if (error) throw new Error(error.message);
  return Object.fromEntries(data.map((r) => [r.day, r.reason]));
}

/** Tasks this person sent for review in these days: app time on its own says little. */
export async function finishedTasks(id, from, to) {
  const { data } = await db()
    .from("tasks")
    .select("id, title, completed_at")
    .eq("assignee_id", id)
    .gte("completed_at", `${from}T00:00:00+05:30`)
    .lte("completed_at", `${to}T23:59:59+05:30`)
    .order("completed_at", { ascending: false })
    .limit(50);
  return data || [];
}

/** Daily tidy-up. */
export async function clearOldActivity(now = Date.now()) {
  const day = new Date(now - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  await db().from("activity_days").delete().lt("day", day);
  await db().from("activity_away").delete().lt("day", day);
  await db().from("activity_shifts").delete().lt("day", day);
}
