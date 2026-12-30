import { db } from "@/lib/supabase/server";
import { hashCode, shiftsOf } from "@/lib/activity";
import { pingLive } from "@/lib/live";
import { pushTo } from "@/lib/push";
import { addDays, IDLE_MINUTES, idleEnd, istDay, periodsFor, readNow, shiftEnd, tidyItems } from "@/lib/activityRules";

// The sender on each person's laptop (public/tracker). GET: which stretches of time to send. POST: their totals.
// The code belongs to one person and can only write that person's own days.

const DEVICE = /^[a-z0-9-]{6,40}$/i;
const no = (status, error) => Response.json({ ok: false, error }, { status });

async function personFor(request) {
  const code = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!/^loop_[\w-]{20,60}$/.test(code)) return null;
  const { data } = await db().from("activity_people").select("member_id, agreed_at, last_seen_at, now_kind, now_name, member:members(active)").eq("token_hash", hashCode(code)).maybeSingle();
  return data?.agreed_at && data.member?.active ? data : null;
}

async function openPeriods(person, device) {
  const today = istDay();
  const [shifts, { data, error }] = await Promise.all([
    shiftsOf(person.member_id, addDays(today, -3), today),
    db().from("activity_days").select("day, updated_at").eq("member_id", person.member_id).eq("device", device).gte("day", addDays(today, -3)),
  ]);
  if (error) throw new Error(error.message);
  const open = shifts.find((s) => !s.out_at && shiftEnd(s) > Date.now());
  const periods = periodsFor({ shifts, agreedAt: person.agreed_at, have: Object.fromEntries(data.map((r) => [r.day, r.updated_at])) });
  return { periods, open };
}

/** No mouse or keyboard for 5 minutes: clock out as of then, and tell the person at once. True when it did. */
async function clockOutIdle(person, open, days) {
  const end = open && idleEnd(open, days.flatMap((d) => (Array.isArray(d?.idle) ? d.idle.slice(0, 200) : [])));
  if (!end) return false;
  const { data, error } = await db().from("activity_shifts").update({ out_at: new Date(end).toISOString(), ended_by: "idle" }).eq("id", open.id).is("out_at", null).select("id");
  if (error) throw new Error(error.message);
  if (!data.length) return false; // they clocked out themselves a moment ago
  // What was saved for that day may run past the new end: mark it as old, so every computer sends it again
  await db().from("activity_days").update({ updated_at: open.in_at }).eq("member_id", person.member_id).eq("day", open.day);
  pingLive("clock", () => ({ to: [person.member_id] }));
  await pushTo([person.member_id], { title: "You have been clocked out", body: `Your computer was idle for ${IDLE_MINUTES} minutes. Please clock in again.`, url: "/activity", tag: "clock-idle" });
  return true;
}

export async function GET(request) {
  const person = await personFor(request);
  if (!person) return no(401, "This code doesn't work. Get a new one in Loop.");
  const device = new URL(request.url).searchParams.get("device") || "";
  if (!DEVICE.test(device)) return no(400, "bad device");
  const { periods, open } = await openPeriods(person, device);
  return Response.json({ ok: true, periods, clockedIn: !!open, idleMinutes: IDLE_MINUTES });
}

export async function POST(request) {
  const person = await personFor(request);
  if (!person) return no(401, "This code doesn't work. Get a new one in Loop.");
  const text = await request.text();
  if (text.length > 300_000) return no(413, "too big");
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return no(400, "bad json");
  }
  const at = new Date().toISOString();
  const front = readNow(body?.now);
  // What is in front, for the Live page: one value, only written while clocked in
  const seen = (clockedIn) => ({ last_seen_at: at, ...(clockedIn && front && (front.now_kind !== person.now_kind || front.now_name !== person.now_name) ? { ...front, now_at: at } : {}) });
  const save = (clockedIn) => db().from("activity_people").update(seen(clockedIn)).eq("member_id", person.member_id);
  if (DEVICE.test(body?.device || "") && front && !body.days) {
    const { data } = await db().from("activity_shifts").select("in_at, out_at").eq("member_id", person.member_id).is("out_at", null);
    const on = (data || []).some((s) => shiftEnd(s) > Date.now());
    if (on) await save(true);
    return Response.json({ ok: true, clockedIn: on });
  }
  if (!DEVICE.test(body?.device || "") || !Array.isArray(body.days)) return no(400, "bad request");

  // Only days that are open for this computer, never more time than that day was clocked in for.
  // Each clock-in arrives on its own; a day is saved as their sum.
  const { periods, open } = await openPeriods(person, body.device);
  // The day now ends earlier than what was sent: the sender asks again and sends it anew
  if (await clockOutIdle(person, open, body.days.slice(0, 80))) return Response.json({ ok: true, saved: 0, again: true });
  const most = new Map();
  for (const p of periods) most.set(p.day, (most.get(p.day) || 60) + Math.ceil((Date.parse(p.end) - Date.parse(p.start)) / 1000));
  const secs = (v) => Math.max(Number(v) || 0, 0);
  const time = (v) => (Number.isNaN(Date.parse(v)) ? [] : [new Date(v).toISOString()]);
  const list = (v) => (Array.isArray(v) ? v : []);
  const sums = new Map();
  for (const d of body.days.slice(0, 80)) {
    if (!most.has(d?.day)) continue;
    const s = sums.get(d.day) || sums.set(d.day, { active: 0, total: 0, times: [], apps: [], sites: [] }).get(d.day);
    s.active += secs(d.active);
    s.total += secs(d.total);
    s.times.push(...time(d.first), ...time(d.last));
    s.apps.push(...list(d.apps));
    s.sites.push(...list(d.sites));
  }
  const rows = new Map();
  for (const [day, s] of sums) {
    const total = Math.round(Math.min(s.total, most.get(day)));
    if (!total) continue;
    s.times.sort();
    rows.set(day, { member_id: person.member_id, day, device: body.device, active_s: Math.min(Math.round(s.active), total), total_s: total, first_at: s.times[0] || null, last_at: s.times.at(-1) || null, items: tidyItems(s.apps, s.sites), updated_at: at });
  }
  if (rows.size) {
    const { error } = await db().from("activity_days").upsert([...rows.values()], { onConflict: "member_id,day,device" });
    if (error) return no(500, "not saved");
  }
  await save(!!open);
  return Response.json({ ok: true, saved: rows.size });
}
