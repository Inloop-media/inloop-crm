import "server-only";
// Real-estate bot: twice a week (and on "Check now") it reads the UP and Haryana RERA registers, keeps the
// projects registered in the last ~60 days in Noida, Ghaziabad, Gurugram and Faridabad (not government bodies or
// the big developers, who have big agencies already),
// opens each new one's public page for the builder's email and phone, and adds it to Prospects (bot = 'rera').
// In India a project can't be advertised before RERA registration — so this is the week its marketing starts.
import { db } from "@/lib/supabase/server";
import { pushTo } from "@/lib/push";
import { leadListeners } from "@/lib/linkedinBot";
import { BIG_BUILDERS, GOVT, faridabadNew, gurugramNew, hrDetail, typeFromName, upDetail, upNew } from "@/lib/rera/scrape";

export const CITIES = ["Noida", "Ghaziabad", "Gurugram", "Faridabad"];
export const MIGRATION = "Run migration 042_rera_bot.sql in Supabase first.";
const BUDGET_MS = 270e3; // stay inside the 300 s function limit

/** Residential / Commercial / Plotted / Mixed: UP's list says it; for Haryana the form's planned spending does (a name like "Business Square" wins). */
const kindOf = (p, d) => {
  const byName = typeFromName(p.project);
  return byName === "Commercial" || byName === "Plotted" ? byName : p.type || d.type || byName;
};

function toProspect(p, d, runId) {
  const type = kindOf(p, d);
  const lines = [
    `${p.project} — ${p.city}${type ? ` · ${type}` : ""}${d.units ? ` · ${d.units} units` : ""}`,
    `RERA no.: ${p.reg} (${p.source})`,
    p.registered ? `Registered: ${new Date(p.registered).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}` : "",
    p.completion ? `Completion: ${p.completion}` : "",
    d.address ? `Builder's address: ${d.address}` : "",
    d.website ? `Website: ${d.website}` : "",
    d.phone2 ? `Other number: ${d.phone2}` : "",
  ].filter(Boolean);
  return {
    bot: "rera",
    external_id: p.reg.slice(0, 200),
    name: p.builder.slice(0, 200),
    headline: `${p.project} · ${p.city}${type ? ` · ${type}` : ""}`.slice(0, 400),
    profile_url: p.url.slice(0, 1000),
    post_url: p.url.slice(0, 1000),
    post_text: lines.join("\n").slice(0, 5000),
    posted_at: p.registered || d.submitted || null,
    email: (d.email || "").slice(0, 200),
    phone: (d.phone || "").replace(/\s+/g, "").slice(0, 40),
    location: p.city,
    extra: { project: p.project, reg: p.reg, source: p.source, type, units: d.units || 0, website: d.website || "", phone2: d.phone2 || "", completion: p.completion || "" },
    run_id: runId,
  };
}

/** Start a check (the caller runs `scanRera(id)`, e.g. in after()). */
export async function newReraRun(byId = null, auto = false) {
  const { data: running } = await db().from("lead_bot_runs").select("id, created_at").eq("bot", "rera").eq("status", "running").limit(1);
  if (running?.length && Date.now() - new Date(running[0].created_at).getTime() < 10 * 60e3) return { ok: false, error: "Already checking — give it 2–3 minutes." };
  const { data, error } = await db().from("lead_bot_runs").insert({ bot: "rera", queries: CITIES, auto, created_by: byId }).select("id").single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, id: data.id };
}

/** Read the registers, keep what's new, fetch the builder contact, save. */
export async function scanRera(runId) {
  const start = Date.now();
  const errors = [];
  try {
    const lists = await Promise.allSettled([upNew(), gurugramNew(), faridabadNew()]);
    lists.forEach((r, i) => r.status === "rejected" && errors.push(`${["UP", "Gurugram", "Faridabad"][i]}: ${r.reason?.message || r.reason}`));
    const found = lists.flatMap((r) => (r.status === "fulfilled" ? r.value : [])).filter((p) => !GOVT.test(p.builder) && !BIG_BUILDERS.test(`${p.builder} ${p.project}`));
    // Skip the ones we already have
    const regs = found.map((p) => p.reg.slice(0, 200));
    const { data: have } = regs.length ? await db().from("prospects").select("external_id").eq("bot", "rera").in("external_id", regs) : { data: [] };
    const known = new Set((have || []).map((x) => x.external_id));
    const fresh = found.filter((p) => !known.has(p.reg.slice(0, 200)));

    const rows = [];
    for (const p of fresh) {
      if (Date.now() - start > BUDGET_MS) break; // the rest come in on the next check
      const d = await (p.source === "UP RERA" ? upDetail(p.url) : hrDetail(p.url)).catch(() => ({}));
      rows.push(toProspect(p, d, runId));
    }
    let added = [];
    if (rows.length) {
      const { data, error } = await db().from("prospects").upsert(rows, { onConflict: "bot,external_id", ignoreDuplicates: true }).select("id, name, headline");
      if (error) throw new Error(/column/.test(error.message) ? MIGRATION : error.message);
      added = data || [];
    }
    const ok = errors.length < 3;
    await db()
      .from("lead_bot_runs")
      .update({ status: ok ? "done" : "failed", found: found.length, added: added.length, error: errors.join(" · ").slice(0, 300) || null, finished_at: new Date().toISOString() })
      .eq("id", runId);
    if (added.length) {
      await pushTo(await leadListeners(), {
        title: `🏗️ ${added.length} new real-estate ${added.length === 1 ? "project" : "projects"} on RERA`,
        body: `${added
          .slice(0, 3)
          .map((x) => x.headline.split(" · ").slice(0, 2).join(", "))
          .join(" · ")}${added.length > 3 ? ` +${added.length - 3} more` : ""}`,
        url: "/bots/real-estate",
        tag: `rera-${runId}`,
      });
    }
    return { found: found.length, added: added.length, errors };
  } catch (e) {
    await db()
      .from("lead_bot_runs")
      .update({ status: "failed", error: String(e.message).slice(0, 300), finished_at: new Date().toISOString() })
      .eq("id", runId);
    return { error: e.message };
  }
}

/** Page data. */
export async function reraPage(show = "new") {
  const [{ data: runs, error }, { data: prospects, error: e2 }, ...counts] = await Promise.all([
    db()
      .from("lead_bot_runs")
      .select("id, status, found, added, error, auto, created_at, finished_at, by:members!lead_bot_runs_created_by_fkey(name)")
      .eq("bot", "rera")
      .order("created_at", { ascending: false })
      .limit(8),
    db()
      .from("prospects")
      .select("id, name, headline, profile_url, post_text, posted_at, email, phone, location, extra, status, lead_id, created_at")
      .eq("bot", "rera")
      .eq("status", show)
      .order("posted_at", { ascending: false, nullsFirst: false })
      .limit(300),
    ...["new", "lead", "skipped"].map((s) => db().from("prospects").select("id", { count: "exact", head: true }).eq("bot", "rera").eq("status", s)),
  ]);
  if (error || e2) return { migration: true, runs: [], prospects: [], counts: {} };
  return { runs: runs || [], prospects: prospects || [], counts: { new: counts[0].count || 0, lead: counts[1].count || 0, skipped: counts[2].count || 0 } };
}
