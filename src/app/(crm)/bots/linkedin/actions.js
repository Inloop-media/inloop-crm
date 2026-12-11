"use server";
// The lead bots (LinkedIn, Reddit): settings, "Run now", collecting results, and turning a post into a lead.

import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { addEvents } from "@/lib/leads";
import { pingLive } from "@/lib/live";
import { canUseLeadBots } from "@/lib/permissions";
import { BOTS, MIGRATION, RUNS_PER_DAY, SINCE, startBotRun, startMapsRun, syncBotRuns } from "@/lib/leadBots";

const fail = (error) => ({ ok: false, error: String(error?.message || error).slice(0, 300) });
const NO = "Only admin, the sales head and the tech heads use the lead bots.";
const done = (bot) => {
  revalidatePath(BOTS[bot]?.path || "/bots/linkedin");
  return { ok: true };
};

/** Save a bot's keywords, limits and schedule. */
export async function saveBotConfig(bot, input) {
  const me = await requireMember();
  if (!canUseLeadBots(me)) return fail(NO);
  const b = BOTS[bot];
  if (!b) return fail("Unknown bot.");
  const keywords = [
    ...new Set(
      String(input?.keywords || "")
        .split("\n")
        .map((k) => k.trim().slice(0, 120))
        .filter(Boolean),
    ),
  ].slice(0, 20);
  if (!keywords.length) return fail("Add at least one keyword.");
  const settings = {
    keywords,
    maxPosts: Math.min(Math.max(Math.round(Number(input?.maxPosts) || b.defaults.maxPosts), 1), 100),
    since: SINCE.some(([v]) => v === input?.since) ? input.since : b.defaults.since,
    auto: Boolean(input?.auto),
    runsPerDay: RUNS_PER_DAY.includes(Number(input?.runsPerDay)) ? Number(input.runsPerDay) : 1,
    cap: Math.min(Math.max(Number(input?.cap) || b.defaults.cap, 0.05), 5),
    ...(b.defaults.country ? { country: /^[A-Z]{2}$/.test(String(input?.country || "")) ? input.country : b.defaults.country } : {}),
  };
  const { error } = await db().from("bot_config").upsert({ bot, settings, updated_at: new Date().toISOString() });
  if (error) return fail(/bot_config/.test(error.message) ? MIGRATION : error);
  return done(bot);
}

export async function runBotNow(bot) {
  const me = await requireMember();
  if (!canUseLeadBots(me)) return fail(NO);
  if (!BOTS[bot]) return fail("Unknown bot.");
  const r = await startBotRun(bot, me.id);
  if (!r.ok) return r;
  return done(bot);
}

/** Check Apify for finished runs now. */
export async function refreshBots(bot) {
  const me = await requireMember();
  if (!canUseLeadBots(me)) return fail(NO);
  const r = await syncBotRuns();
  revalidatePath(BOTS[bot]?.path || "/bots/linkedin");
  return { ok: true, ...r };
}

const company = (headline) => (String(headline).match(/(?:\bat\b|@)\s*([^|•·,\n]+)/i)?.[1] || "").trim().slice(0, 200);

/** Turn a prospect into a normal lead (unassigned — the sales head hands it out). */
export async function makeLeadFromProspect(id) {
  const me = await requireMember();
  // Whoever runs the lead bots turns a post into a lead (admin / ops, the sales head, the development managers)
  if (!canUseLeadBots(me)) return fail("Only the people who run the lead bots add leads from here.");
  const { data: p } = await db().from("prospects").select("*").eq("id", id).maybeSingle();
  if (!p) return fail("Not found.");
  if (p.lead_id) return { ok: true, leadId: p.lead_id };
  if (p.bot === "meta") return metaLead(me, p);
  if (p.bot === "maps") return mapsLead(me, p);
  const reddit = p.bot === "reddit";
  const [first, ...rest] = String(p.name || (reddit ? "Reddit lead" : "LinkedIn lead")).split(" ");
  const posted = p.posted_at ? new Date(p.posted_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }) : "";
  const row = {
    first_name: first.slice(0, 100),
    last_name: rest.join(" ").slice(0, 100),
    brand: reddit ? "" : company(p.headline),
    details: [
      `Asked on ${reddit ? `Reddit${p.headline ? ` (${p.headline})` : ""}` : "LinkedIn"}${posted ? ` (${posted})` : ""}:`,
      p.post_text,
      "",
      !reddit && p.headline && `Headline: ${p.headline}`,
      p.post_url && `Post: ${p.post_url}`,
      p.profile_url && `Profile: ${p.profile_url}`,
    ]
      .filter((x) => x !== false && x !== null && x !== undefined)
      .join("\n")
      .slice(0, 8000),
    source: reddit ? "reddit" : "linkedin",
  };
  const { data: lead, error } = await db().from("leads").insert(row).select("id").single();
  if (error) return fail(error);
  await addEvents(lead.id, me.id, [{ type: "created", data: { source: row.source } }]);
  await db().from("prospects").update({ status: "lead", lead_id: lead.id, acted_by: me.id, acted_at: new Date().toISOString() }).eq("id", p.id);
  revalidatePath("/leads");
  pingLive("leads");
  done(p.bot);
  return { ok: true, leadId: lead.id };
}

/** An advertiser found in the Meta Ad Library → a lead for that business. */
async function metaLead(me, p) {
  const site = String(p.post_text).match(/Website: (\S+)/)?.[1] || "";
  const row = {
    first_name: String(p.name).slice(0, 100),
    last_name: "",
    brand: String(p.name).slice(0, 200),
    details: [`Running Facebook / Instagram ads (${p.headline}).`, "", p.post_text, "", `Their ads: ${p.post_url}`, p.profile_url && `Facebook page: ${p.profile_url}`, site && `Website: ${site}`]
      .filter((x) => x !== false && x !== null && x !== undefined)
      .join("\n")
      .slice(0, 8000),
    source: "meta_ads",
  };
  const { data: lead, error } = await db().from("leads").insert(row).select("id").single();
  if (error) return fail(error);
  await addEvents(lead.id, me.id, [{ type: "created", data: { source: "meta_ads" } }]);
  await db().from("prospects").update({ status: "lead", lead_id: lead.id, acted_by: me.id, acted_at: new Date().toISOString() }).eq("id", p.id);
  revalidatePath("/leads");
  pingLive("leads");
  done("meta");
  return { ok: true, leadId: lead.id };
}

/** Google Maps: start a search — what (category), where (area) and how many. */
export async function runMapsSearch(input) {
  const me = await requireMember();
  if (!canUseLeadBots(me)) return fail(NO);
  const r = await startMapsRun({ category: input?.category, area: input?.area, count: input?.count, emails: input?.emails !== false }, me.id);
  if (!r.ok) return r;
  return done("maps");
}

/** A business found on Google Maps → a lead with its phone, email and address filled in. */
async function mapsLead(me, p) {
  const row = {
    first_name: String(p.name).slice(0, 100),
    last_name: "",
    brand: String(p.name).slice(0, 200),
    phone: String(p.phone || "").slice(0, 60),
    email: String(p.email || "").split(",")[0].trim().slice(0, 200),
    location: String(p.address || "").slice(0, 300),
    details: [
      `Found on Google Maps${p.category ? ` (${p.category})` : ""}.`,
      p.post_text,
      p.rating ? `Rating: ${p.rating} ★ (${p.reviews} reviews)` : "",
      p.website && `Website: ${p.website}`,
      p.email && p.email.includes(",") && `Other emails: ${p.email}`,
      p.post_url && `Google Maps: ${p.post_url}`,
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 8000),
    source: "google_maps",
  };
  const { data: lead, error } = await db().from("leads").insert(row).select("id").single();
  if (error) return fail(error);
  await addEvents(lead.id, me.id, [{ type: "created", data: { source: "google_maps" } }]);
  await db().from("prospects").update({ status: "lead", lead_id: lead.id, acted_by: me.id, acted_at: new Date().toISOString() }).eq("id", p.id);
  revalidatePath("/leads");
  pingLive("leads");
  done("maps");
  return { ok: true, leadId: lead.id };
}

/** Not a fit: hide it (or bring it back). */
export async function setProspectSkipped(id, skipped = true) {
  const me = await requireMember();
  if (!canUseLeadBots(me)) return fail(NO);
  const { data, error } = await db()
    .from("prospects")
    .update({ status: skipped ? "skipped" : "new", acted_by: me.id, acted_at: new Date().toISOString() })
    .eq("id", id)
    .neq("status", "lead")
    .select("bot");
  if (error) return fail(error);
  return done(data?.[0]?.bot);
}
