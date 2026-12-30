import { db } from "@/lib/supabase/server";
import { hashCode, shiftsOf } from "@/lib/activity";
import { addDays, istDay, periodsFor, tidyItems } from "@/lib/activityRules";

// The sender on each person's laptop (public/tracker). GET: which stretches of time to send. POST: their totals.
// The code belongs to one person and can only write that person's own days.

const DEVICE = /^[a-z0-9-]{6,40}$/i;
const no = (status, error) => Response.json({ ok: false, error }, { status });

async function personFor(request) {
  const code = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!/^loop_[\w-]{20,60}$/.test(code)) return null;
  const { data } = await db().from("activity_people").select("member_id, agreed_at, last_seen_at, member:members(active)").eq("token_hash", hashCode(code)).maybeSingle();
  return data?.agreed_at && data.member?.active ? data : null;
}

async function openPeriods(person, device) {
  const today = istDay();
  const [shifts, { data, error }] = await Promise.all([
    shiftsOf(person.member_id, addDays(today, -3), today),
    db().from("activity_days").select("day, updated_at").eq("member_id", person.member_id).eq("device", device).gte("day", addDays(today, -3)),
  ]);
  if (error) throw new Error(error.message);
  return periodsFor({ shifts, agreedAt: person.agreed_at, have: Object.fromEntries(data.map((r) => [r.day, r.updated_at])) });
}

export async function GET(request) {
  const person = await personFor(request);
  if (!person) return no(401, "This code doesn't work. Get a new one in Loop.");
  const device = new URL(request.url).searchParams.get("device") || "";
  if (!DEVICE.test(device)) return no(400, "bad device");
  return Response.json({ ok: true, periods: await openPeriods(person, device) });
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
  if (!DEVICE.test(body?.device || "") || !Array.isArray(body.days)) return no(400, "bad request");

  // Only days that are open for this computer, never more time than that day was clocked in for.
  // Each clock-in arrives on its own; a day is saved as their sum.
  const most = new Map();
  for (const p of await openPeriods(person, body.device)) most.set(p.day, (most.get(p.day) || 60) + Math.ceil((Date.parse(p.end) - Date.parse(p.start)) / 1000));
  const now = new Date().toISOString();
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
    rows.set(day, { member_id: person.member_id, day, device: body.device, active_s: Math.min(Math.round(s.active), total), total_s: total, first_at: s.times[0] || null, last_at: s.times.at(-1) || null, items: tidyItems(s.apps, s.sites), updated_at: now });
  }
  if (rows.size) {
    const { error } = await db().from("activity_days").upsert([...rows.values()], { onConflict: "member_id,day,device" });
    if (error) return no(500, "not saved");
  }
  await db().from("activity_people").update({ last_seen_at: now }).eq("member_id", person.member_id);
  return Response.json({ ok: true, saved: rows.size });
}
