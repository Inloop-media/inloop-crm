"use server";

import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { addEvents } from "@/lib/leads";
import { pingLive } from "@/lib/live";
import { canCreateLead, canUseLeadBots } from "@/lib/permissions";
import { DEFAULTS, MIGRATION, SINCE, startLinkedinRun, syncLinkedinRuns } from "@/lib/linkedinBot";

const fail = (error) => ({ ok: false, error: String(error?.message || error).slice(0, 300) });
const NO = "Only admin, the sales head and the tech heads use the LinkedIn bot.";
const done = () => {
  revalidatePath("/bots/linkedin");
  return { ok: true };
};

/** Save the keywords and limits. */
export async function saveLinkedinConfig(input) {
  const me = await requireMember();
  if (!canUseLeadBots(me)) return fail(NO);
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
    maxPosts: Math.min(Math.max(Math.round(Number(input?.maxPosts) || DEFAULTS.maxPosts), 1), 100),
    since: SINCE.some(([v]) => v === input?.since) ? input.since : DEFAULTS.since,
    auto: Boolean(input?.auto),
    cap: Math.min(Math.max(Number(input?.cap) || DEFAULTS.cap, 0.05), 5),
  };
  const { error } = await db().from("bot_config").upsert({ bot: "linkedin", settings, updated_at: new Date().toISOString() });
  if (error) return fail(/bot_config/.test(error.message) ? MIGRATION : error);
  return done();
}

export async function runLinkedinNow() {
  const me = await requireMember();
  if (!canUseLeadBots(me)) return fail(NO);
  const r = await startLinkedinRun(me.id);
  if (!r.ok) return r;
  return done();
}

/** Check Apify for finished runs now. */
export async function refreshLinkedin() {
  const me = await requireMember();
  if (!canUseLeadBots(me)) return fail(NO);
  const r = await syncLinkedinRuns();
  revalidatePath("/bots/linkedin");
  return { ok: true, ...r };
}

const company = (headline) => (String(headline).match(/(?:\bat\b|@)\s*([^|•·,\n]+)/i)?.[1] || "").trim().slice(0, 200);

/** Turn a prospect into a normal lead (unassigned — the sales head hands it out). */
export async function makeLeadFromProspect(id) {
  const me = await requireMember();
  if (!canCreateLead(me)) return fail("Only admin and the sales head add leads.");
  const { data: p } = await db().from("prospects").select("*").eq("id", id).maybeSingle();
  if (!p) return fail("Not found.");
  if (p.lead_id) return { ok: true, leadId: p.lead_id };
  const [first, ...rest] = String(p.name || "LinkedIn lead").split(" ");
  const posted = p.posted_at ? new Date(p.posted_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }) : "";
  const row = {
    first_name: first.slice(0, 100),
    last_name: rest.join(" ").slice(0, 100),
    brand: company(p.headline),
    details: [
      `Asked on LinkedIn${posted ? ` (${posted})` : ""}:`,
      p.post_text,
      "",
      p.headline && `Headline: ${p.headline}`,
      p.post_url && `Post: ${p.post_url}`,
      p.profile_url && `Profile: ${p.profile_url}`,
    ]
      .filter((x) => x !== false && x !== null)
      .join("\n")
      .slice(0, 8000),
    source: "linkedin",
  };
  const { data: lead, error } = await db().from("leads").insert(row).select("id").single();
  if (error) return fail(error);
  await addEvents(lead.id, me.id, [{ type: "created", data: { source: "linkedin" } }]);
  await db().from("prospects").update({ status: "lead", lead_id: lead.id, acted_by: me.id, acted_at: new Date().toISOString() }).eq("id", p.id);
  revalidatePath("/leads");
  pingLive("leads");
  revalidatePath("/bots/linkedin");
  return { ok: true, leadId: lead.id };
}

/** Not a fit: hide it (or bring it back). */
export async function setProspectSkipped(id, skipped = true) {
  const me = await requireMember();
  if (!canUseLeadBots(me)) return fail(NO);
  const { error } = await db()
    .from("prospects")
    .update({ status: skipped ? "skipped" : "new", acted_by: me.id, acted_at: new Date().toISOString() })
    .eq("id", id)
    .neq("status", "lead");
  if (error) return fail(error);
  return done();
}
