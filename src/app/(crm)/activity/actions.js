"use server";

import { revalidatePath, updateTag } from "next/cache";
import { requireMember } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { isAdmin } from "@/lib/permissions";
import { hashCode, newCode } from "@/lib/activity";
import { addDays, AWAY_REASONS, istDay } from "@/lib/activityRules";

const isUuid = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ""));
const bad = (error) => ({ ok: false, error });
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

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

/** Admin: office hours. Nothing outside them is sent. */
export async function saveHours({ open, close, days } = {}) {
  await requireMember(isAdmin);
  if (!TIME.test(open) || !TIME.test(close) || open >= close) return bad("The closing time has to be after the opening time.");
  const list = [...new Set((Array.isArray(days) ? days : []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];
  if (!list.length) return bad("Pick at least one day.");
  const { error } = await db().from("app_settings").upsert({ key: "activity_hours", value: { open, close, days: list }, updated_at: new Date().toISOString() });
  if (error) return bad(error.message);
  revalidatePath("/activity", "layout");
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
