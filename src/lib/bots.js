import "server-only";
import { db } from "@/lib/supabase/server";

// Bots run on their own here, apart from the lead flow (the lead CRL/proposal jobs live in `jobs`).
export const BOT_BUCKET = "lead-docs";
export const BOT_PREFIX = "bots/";
export const MIGRATION = "Run migration 038_bot_runs.sql in Supabase first, to turn on Bots.";

export const PROPOSAL_MIGRATION = "Run migration 045_proposal_bot.sql in Supabase first, to turn on the Proposal bot.";

const COLS = "id, bot, name, status, progress, result_url, error, attempts, created_at, started_at, heartbeat_at, finished_at, by:members!bot_runs_created_by_fkey(name)";

/** Recent runs, newest first: { runs, migration } */
export async function listBotRuns(bot = "crl", limit = 30) {
  const proposal = bot === "proposal";
  const { data, error } = await db()
    .from("bot_runs")
    .select(proposal ? `${COLS}, input, files, feedback, revision` : COLS)
    .eq("bot", bot)
    .order("created_at", { ascending: false })
    .limit(limit);
  // Before migration 045 the proposal columns (and the 'proposal' bot) don't exist yet
  if (error) return { runs: [], migration: /bot_runs|input|files|feedback|revision|column/.test(error.message) };
  // Waiting 2 minutes with nobody picking it up = the Mac worker isn't on
  const now = new Date().getTime();
  let runs = (data || []).map((r) => ({ ...r, stale: r.status === "queued" && now - new Date(r.created_at).getTime() > 120e3 }));
  if (proposal) {
    // Download links for the finished decks (1 hour)
    const paths = runs.flatMap((r) => (r.files || []).map((f) => f.path)).filter(Boolean);
    let signed = {};
    if (paths.length) {
      const { data: urls } = await db().storage.from(BOT_BUCKET).createSignedUrls(paths, 3600, { download: true });
      signed = Object.fromEntries((urls || []).filter((x) => x.signedUrl).map((x) => [x.path, x.signedUrl]));
    }
    runs = runs.map((r) => ({ ...r, files: (r.files || []).map((f) => ({ name: f.name, size: f.size, href: signed[f.path] || "" })) }));
  }
  return { runs, migration: false };
}

/** Finished CRL links from the CRL bot, to pick one for a proposal. */
export async function recentCrlLinks(limit = 20) {
  const { data } = await db().from("bot_runs").select("name, result_url").eq("bot", "crl").eq("status", "done").not("result_url", "is", null).order("created_at", { ascending: false }).limit(limit);
  return (data || []).map((r) => ({ name: r.name, url: r.result_url }));
}
