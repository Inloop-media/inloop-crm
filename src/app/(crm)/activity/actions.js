"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requireMember } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { isAdmin } from "@/lib/permissions";
import { hashCode, myClock, newCode } from "@/lib/activity";
import { addDays, AWAY_REASONS, istDay, readName, shiftEnd } from "@/lib/activityRules";

const isUuid = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ""));
const bad = (error) => ({ ok: false, error });

/** Admin: put someone in the trial. Nothing is tracked until they agree on their own page. */
export async function addToTrial(id) {
  await requireMember(isAdmin);
  if (!isUuid(id)) return bad("Pick a person.");
  const { error } = await db().from("activity_people").upsert({ member_id: id }, { onConflict: "member_id", ignoreDuplicates: true });
  if (error) return bad(error.message);
  updateTag("activity");
  revalidatePath("/activity", "layout");
  return { ok: true };
}

/** Admin: take someone out. Their code stops working at once. Days already saved stay until they're 90 days old. */
export async function removeFromTrial(id) {
  await requireMember(isAdmin);
  if (!isUuid(id)) return bad("Pick a person.");
  const { error } = await db().from("activity_people").delete().eq("member_id", id);
  if (error) return bad(error.message);
  updateTag("activity");
  revalidatePath("/activity", "layout");
  return { ok: true };
}

/** Closes whatever is open: now, or at its limit if that has passed. */
async function closeShifts(id) {
  const { data, error } = await db().from("activity_shifts").select("id, in_at, out_at").eq("member_id", id).is("out_at", null);
  if (error) return error;
  for (const s of data) {
    const { error: e } = await db().from("activity_shifts").update({ out_at: new Date(Math.min(Date.now(), shiftEnd(s))).toISOString() }).eq("id", s.id).is("out_at", null);
    if (e) return e;
  }
  return null;
}

/** The person themselves: work starts. Their computer's time counts from now. */
export async function clockIn() {
  const me = await requireMember();
  const { data: row } = await db().from("activity_people").select("agreed_at").eq("member_id", me.id).maybeSingle();
  if (!row?.agreed_at) return bad("Open Work activity and agree first.");
  const clock = await myClock(me.id);
  if (!clock?.since) {
    const left = await closeShifts(me.id); // one from another day that was never clocked out
    if (left) return bad("That didn't work. Try again.");
    const now = Date.now();
    const { error } = await db().from("activity_shifts").insert({ member_id: me.id, day: istDay(now), in_at: new Date(now).toISOString() });
    if (error && error.code !== "23505") return bad("That didn't work. Try again.");
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** The person themselves: work ends. */
export async function clockOut() {
  const me = await requireMember();
  if (await closeShifts(me.id)) return bad("That didn't work. Try again.");
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Admin: what an app or website counts as, for one team or everyone ("all"). Past days change too. */
export async function rateApp({ kind, name, team, rating } = {}) {
  await requireMember(isAdmin);
  const n = String(name || "").trim().toLowerCase().slice(0, 100);
  if (!["app", "site"].includes(kind) || !n || ![1, 0, -1].includes(rating) || !(team === "all" || isUuid(team))) return bad("That didn't work. Refresh and try again.");
  const { error } = await db().from("activity_rules").upsert({ kind, name: n, team, rating }, { onConflict: "kind,name,team" });
  if (error) return bad(error.message);
  revalidatePath("/activity", "layout");
  return { ok: true };
}

/** Admin: add apps and websites to a team's list before anyone has used them. Several at once, with commas or new lines. */
export async function addApps({ names, team, rating } = {}) {
  await requireMember(isAdmin);
  if (![1, 0, -1].includes(rating) || !(team === "all" || isUuid(team))) return bad("That didn't work. Refresh and try again.");
  const typed = String(names || "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  if (!typed.length) return bad("Type an app or a website.");
  if (typed.length > 50) return bad("Add up to 50 at a time.");
  const read = typed.map((t) => [t, readName(t)]);
  const wrong = read.filter(([, r]) => !r).map(([t]) => t.slice(0, 40));
  if (wrong.length) return bad(`Can't add ${wrong.join(", ")}. For a browser, add the website instead.`);
  const rows = new Map(read.map(([, r]) => [`${r.kind}|${r.name.toLowerCase()}`, { kind: r.kind, name: r.name.toLowerCase(), team, rating }]));
  const { error } = await db().from("activity_rules").upsert([...rows.values()], { onConflict: "kind,name,team" });
  if (error) return bad(error.message);
  revalidatePath("/activity", "layout");
  return { ok: true };
}

/** Admin: take a name off a team's list. */
export async function removeApp({ kind, name, team } = {}) {
  await requireMember(isAdmin);
  if (!["app", "site"].includes(kind) || !(team === "all" || isUuid(team))) return bad("That didn't work. Refresh and try again.");
  const { error } = await db().from("activity_rules").delete().eq("kind", kind).eq("name", String(name || "").toLowerCase()).eq("team", team);
  if (error) return bad(error.message);
  revalidatePath("/activity", "layout");
  return { ok: true };
}

/** The person themselves: agree, and get a code for their computer. A new code stops the old one. */
export async function agreeAndGetCode(agreed) {
  const me = await requireMember();
  if (agreed !== true) return bad("Tick the box first.");
  const { data: row } = await db().from("activity_people").select("agreed_at").eq("member_id", me.id).maybeSingle();
  if (!row) return bad("You're not in the trial. Ask the admin to add you.");
  const code = newCode();
  const { error } = await db()
    .from("activity_people")
    .update({ token_hash: hashCode(code), agreed_at: row.agreed_at || new Date().toISOString() })
    .eq("member_id", me.id);
  if (error) return bad(error.message);
  return { ok: true, code };
}

/** The person themselves: stop. The code is thrown away, so nothing more is accepted. */
export async function stopSharing() {
  const me = await requireMember();
  await closeShifts(me.id);
  const { error } = await db().from("activity_people").update({ token_hash: null, agreed_at: null, last_seen_at: null }).eq("member_id", me.id);
  if (error) return bad(error.message);
  revalidatePath("/activity", "layout");
  return { ok: true };
}

/** The person themselves: "I was on a shoot" for a day in the last week. An empty reason clears it. */
export async function setAway(day, reason) {
  const me = await requireMember();
  const today = istDay();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today || day < addDays(today, -7)) return bad("Only the last 7 days can be changed.");
  if (reason && !AWAY_REASONS.includes(reason)) return bad("Pick one from the list.");
  const q = db().from("activity_away");
  const { error } = reason ? await q.upsert({ member_id: me.id, day, reason }, { onConflict: "member_id,day" }) : await q.delete().eq("member_id", me.id).eq("day", day);
  if (error) return bad(error.message);
  revalidatePath("/activity");
  return { ok: true };
}
