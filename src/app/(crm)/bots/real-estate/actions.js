"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { addEvents } from "@/lib/leads";
import { pingLive } from "@/lib/live";
import { canCreateLead, canUseLeadBots } from "@/lib/permissions";
import { newReraRun, scanRera } from "@/lib/rera";

const fail = (error) => ({ ok: false, error: String(error?.message || error).slice(0, 300) });
const NO = "Only admin, the sales head and the tech heads use the real-estate bot.";

/** "Check now": starts the check and returns at once; the page keeps looking for the result. */
export async function checkReraNow() {
  const me = await requireMember();
  if (!canUseLeadBots(me)) return fail(NO);
  const run = await newReraRun(me.id);
  if (!run.ok) return run;
  after(() => scanRera(run.id));
  revalidatePath("/bots/real-estate");
  return { ok: true };
}

/** A project → a normal lead (the builder), unassigned — the sales head hands it out. */
export async function makeReraLead(id) {
  const me = await requireMember();
  if (!canCreateLead(me)) return fail("Only admin and the sales head add leads.");
  const { data: p } = await db().from("prospects").select("*").eq("id", id).eq("bot", "rera").maybeSingle();
  if (!p) return fail("Not found.");
  if (p.lead_id) return { ok: true, leadId: p.lead_id };
  const row = {
    brand: p.name.slice(0, 200),
    phone: p.phone || "",
    email: p.email || "",
    location: p.location || "",
    service: "Real estate — project launch",
    details: [`New RERA project: ${p.post_text}`, "", `RERA page: ${p.profile_url}`].join("\n").slice(0, 8000),
    source: "rera",
  };
  const { data: lead, error } = await db().from("leads").insert(row).select("id").single();
  if (error) return fail(error);
  await addEvents(lead.id, me.id, [{ type: "created", data: { source: "rera" } }]);
  await db().from("prospects").update({ status: "lead", lead_id: lead.id, acted_by: me.id, acted_at: new Date().toISOString() }).eq("id", p.id);
  revalidatePath("/leads");
  pingLive("leads");
  revalidatePath("/bots/real-estate");
  return { ok: true, leadId: lead.id };
}

export async function setReraSkipped(id, skipped = true) {
  const me = await requireMember();
  if (!canUseLeadBots(me)) return fail(NO);
  const { error } = await db()
    .from("prospects")
    .update({ status: skipped ? "skipped" : "new", acted_by: me.id, acted_at: new Date().toISOString() })
    .eq("id", id)
    .eq("bot", "rera")
    .neq("status", "lead");
  if (error) return fail(error);
  revalidatePath("/bots/real-estate");
  return { ok: true };
}
