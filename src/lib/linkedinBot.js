import "server-only";
// LinkedIn lead bot. Searches LinkedIn posts for people asking for an agency ("looking for a creative agency",
// "need a website developer"…) with Apify's "LinkedIn Post Search Scraper (No Cookies)" — no LinkedIn login, so
// no account of ours is at risk. Runs on Apify (not the Mac worker): "Run now" starts a run, and the page / the
// cron pick up the results when it's finished. Each run has a spending cap, so it stays inside Apify's free $5.
import { db } from "@/lib/supabase/server";
import { pushTo } from "@/lib/push";
import { listGroups } from "@/lib/leads";
import { headIdsOf } from "@/lib/groups";

const ACTOR = "harvestapi~linkedin-post-search";
const API = "https://api.apify.com/v2";
export const PRICE_PER_POST = 0.002; // USD, free plan
export const MIGRATION = "Run migration 041_linkedin_bot.sql in Supabase first.";
/** "Run now" waits this long after the last search (it would only read the same posts again). */
export const GAP_HOURS = 6;
export const hasToken = () => Boolean(process.env.APIFY_TOKEN);

export const DEFAULTS = {
  keywords: ["looking for a creative agency", "looking for a digital marketing agency", "looking for a social media agency", "need a website developer", "recommend a branding agency"],
  maxPosts: 15, // per keyword
  since: "24h", // 24h | week | month
  auto: false, // run once a day by itself
  cap: 0.5, // most one run may spend (USD)
};
export const SINCE = [
  ["24h", "Last 24 hours"],
  ["week", "Last 7 days"],
  ["month", "Last 30 days"],
];

async function apify(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${process.env.APIFY_TOKEN}`, "Content-Type": "application/json", ...(init.headers || {}) },
    cache: "no-store",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error?.message || `Apify said ${res.status}`);
  return body;
}

/** The bot's settings (defaults filled in). */
export async function linkedinConfig() {
  const { data, error } = await db().from("bot_config").select("settings").eq("bot", "linkedin").maybeSingle();
  if (error) return { ...DEFAULTS, migration: true };
  return { ...DEFAULTS, ...(data?.settings || {}) };
}

/* ------------------------------ Filter ------------------------------ */

// Someone asking for an agency (within a few words): "looking for a digital marketing agency", "can anyone
// recommend a branding studio"… Posts asking for one person (a social media manager, a developer) are left out.
const WHAT = "(?:agency|agencies|studio|studios|firm|production house)";
("(?:agency|agencies|studio|freelancer|partner|developer|designer|social media|smm|marketing|marketer|website|web ?site|web (?:design|development)|branding|brand identity|logo|seo|performance|ads|video editor|content creator|content writer|creatives?)");
const ASK = new RegExp(
  `\\b(?:looking for|look(?:ing)? out for|in search of|searching for|seeking|need(?:ed|s)?|require[sd]?|want(?:ed)?|hiring|recommend(?:ation)?s?|suggest(?:ion)?s?|referrals?|anyone (?:know|have|recommend)|can anyone|who can|help me find)\\b[^.?!\\n]{0,60}?\\b${WHAT}`,
  "i",
);
// …and not someone selling their own services, thanking a client, or sharing an article
const OFFER =
  /\b(we offer|we provide|we deliver|we specialize|our services|our agency|our team (?:can|will)|i help|we help|let me help|i offer|i provide|i can help|dm (?:me|us)(?: for| to| now)?|inbox (?:me|us)|hire me|available for (?:freelance|work|new|projects)|open to work|check out (?:my|our)|my portfolio|book a (?:free )?(?:call|consultation)|let'?s connect if|i'?m a (?:freelance|designer|developer|marketer|digital)|i am a (?:freelance|designer|developer|marketer|digital)|we'?re an? (?:agency|studio)|for choosing|ready to grow|grow your business|package|free audit|limited budget|starting at|per month only|link in (?:bio|comments)|looking for the best|top \\d+|best [^.]{0,30} agencies|for your (?:business|brand|clinic|company|startup)|your business|let'?s understand|what'?s the difference|difference between|here'?s how|tips to|key takeaways)\b/i;
// …and not a job opening (part-time / full-time hire, internship, send your CV) — we want clients, not jobs
const JOB =
  /\b(part[- ]?time|full[- ]?time|internship|intern\b|job (?:opening|role|post)|it'?s a (?:part|full)|vacancy|vacancies|salary|stipend|ctc|lpa|per hour|hourly|send (?:your )?(?:cv|resume)|share (?:your )?(?:cv|resume)|apply (?:now|here|at|via)|how to apply|years? of experience|yrs? exp|responsible for\s*:|responsibilities|requirements\s*:|qualifications|job description|jd\b|we'?re hiring|we are hiring|#hiring|#jobs?|open (?:role|position)s?|position\s*:|role\s*:|work from home|wfh|remote (?:job|role|position)|candidates?)\b/i;

/** "Need a designer? Need a video editor? Need ads?" — a list of needs is an ad, not someone asking. */
const salesList = (t) => (t.match(/\bneed (?:a|an|someone)\b[^?\n]{0,40}\?/gi) || []).length >= 2;

// The person themselves (or their client) needs one — not a story, a listicle or an ad
const GENUINE =
  /(?:\b(?:we|i|we'?re|i'?m|we are|i am|our (?:client|company|brand|startup|team|business|firm)|one of our clients|my (?:client|company|brand|startup|business))\s+(?:is |are |am )?(?:currently |actively |urgently )?(?:looking|searching|seeking|in search|in need|need|require|want)|\b(?:can|could|does|do) (?:anyone|anybody|someone|you)\b|\bany(?:one)? (?:recommend|suggest)|\brecommendations?\b|\bplease (?:recommend|suggest)|\bsuggest (?:me )?(?:a|an|some|good|any)\b|^\W*(?:looking|searching) for (?:a|an)\b)/im;
// "Looking for a digital marketing agency?" — a question to the reader is an ad
const RHETORICAL = new RegExp(`\\b(?:looking for|need|searching for|want|struggling to find)\\b[^.?!\\n]{0,60}?\\b${WHAT}[^.?!\\n]*\\?`, "i");
// Profiles that sell marketing themselves (their own headline says so)
const SELLER =
  /(digital marketing|marketing (?:specialist|consultant|expert|strategist|manager|agency|professional)|performance marketing|media buyer|social media (?:manager|marketer|specialist|strategist)|\bseo\b|ads (?:specialist|expert|manager)|meta ads|google ads|growth (?:marketer|hacker|partner)|web (?:developer|designer)|full[- ]?stack|ui\/?ux|graphic designer|video editor|creative (?:strategist|director)|content (?:creator|strategist)|brand strateg|gtm|agency (?:owner|founder)|founder (?:of|@|at) [^|]*(?:media|digital|marketing|studio|agency|creative)|\bagency\b)/i;

/** Is this post someone asking for an agency (not someone selling, a story, an article or a job)? */
export const isAsk = (text, headline = "") => {
  const t = String(text || "");
  if (!ASK.test(t) || !GENUINE.test(t)) return false;
  if (OFFER.test(t) || JOB.test(t) || salesList(t)) return false;
  if (RHETORICAL.test(t) && !/\b(?:can|could|does) (?:anyone|anybody)|\bany(?:one)? (?:recommend|suggest)/i.test(t)) return false;
  return !SELLER.test(String(headline || ""));
};

const cleanUrl = (u) => String(u || "").split("?")[0];

function toProspect(item, runId) {
  const a = item.author || {};
  return {
    bot: "linkedin",
    external_id: String(item.id || item.linkedinUrl || "").slice(0, 200),
    name: String(a.name || "").slice(0, 200),
    headline: String(a.info || "").slice(0, 400),
    profile_url: cleanUrl(a.linkedinUrl).slice(0, 500),
    post_url: cleanUrl(item.linkedinUrl).slice(0, 500),
    post_text: String(item.content || "").slice(0, 5000),
    posted_at: item.postedAt?.date || (item.postedAt?.timestamp ? new Date(item.postedAt.timestamp).toISOString() : null),
    likes: Number(item.engagement?.likes) || 0,
    comments: Number(item.engagement?.comments) || 0,
    run_id: runId,
  };
}

/* ------------------------------ Runs ------------------------------ */

/** Start a search on Apify. Returns { ok, id } or { ok: false, error }. */
export async function startLinkedinRun(byId = null, { auto = false } = {}) {
  if (!hasToken()) return { ok: false, error: "Add APIFY_TOKEN in Vercel first." };
  const cfg = await linkedinConfig();
  if (cfg.migration) return { ok: false, error: MIGRATION };
  const keywords = (cfg.keywords || [])
    .map((k) => String(k).trim())
    .filter(Boolean)
    .slice(0, 20);
  if (!keywords.length) return { ok: false, error: "Add at least one keyword." };
  const { data: running } = await db().from("lead_bot_runs").select("id").eq("bot", "linkedin").eq("status", "running").limit(1);
  if (running?.length) return { ok: false, error: "A search is already running — wait for it to finish." };
  // Searching again soon after just reads (and pays for) the same posts
  if (!auto) {
    const { data: last } = await db().from("lead_bot_runs").select("created_at").eq("bot", "linkedin").neq("status", "failed").order("created_at", { ascending: false }).limit(1);
    const since = last?.[0] ? Date.now() - new Date(last[0].created_at).getTime() : Infinity;
    if (since < GAP_HOURS * 3600e3) {
      const m = Math.round(since / 60000);
      const ago = m < 60 ? `${m} min` : `${Math.round(m / 60)}h`;
      return { ok: false, error: `Already searched ${ago} ago — it'd read the same posts again. New posts come in by tomorrow.` };
    }
  }

  const input = { searchQueries: keywords, maxPosts: Math.min(Math.max(Number(cfg.maxPosts) || 15, 1), 100), postedLimit: cfg.since || "24h", sortBy: "date", profileScraperMode: "short" };
  const cap = Math.min(Math.max(Number(cfg.cap) || 0.5, 0.05), 5);
  try {
    const { data: run } = await apify(`/acts/${ACTOR}/runs?maxTotalChargeUsd=${cap}`, { method: "POST", body: JSON.stringify(input) });
    const { data, error } = await db()
      .from("lead_bot_runs")
      .insert({ bot: "linkedin", apify_run_id: run.id, dataset_id: run.defaultDatasetId, queries: keywords, auto, created_by: byId })
      .select("id")
      .single();
    if (error) return { ok: false, error: error.message };
    return { ok: true, id: data.id };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Who hears about new prospects: admin / ops and the sales heads. */
export async function leadListeners() {
  const [{ data: staff }, groups] = await Promise.all([db().from("members").select("id").in("role", ["admin", "ops"]).eq("active", true), listGroups()]);
  const heads = groups.filter((g) => g.kind === "sales").flatMap(headIdsOf);
  return [...new Set([...(staff || []).map((m) => m.id), ...heads])];
}

/** Collect finished runs: keep the posts that ask for help, skip ones we already have. Safe to call often. */
export async function syncLinkedinRuns() {
  if (!hasToken()) return { synced: 0 };
  const { data: runs, error } = await db().from("lead_bot_runs").select("id, apify_run_id, dataset_id, created_at").eq("bot", "linkedin").eq("status", "running");
  if (error || !runs?.length) return { synced: 0 };
  let added = 0;
  for (const r of runs) {
    try {
      const { data: run } = await apify(`/actor-runs/${r.apify_run_id}`);
      if (["READY", "RUNNING"].includes(run.status)) {
        // Over an hour and still going: give up on it
        if (Date.now() - new Date(r.created_at).getTime() < 3600e3) continue;
      }
      const items = ["SUCCEEDED", "TIMED-OUT", "ABORTED"].includes(run.status) ? await apify(`/datasets/${r.dataset_id || run.defaultDatasetId}/items?clean=true&format=json&limit=2000`) : [];
      const list = Array.isArray(items) ? items : [];
      const posts = list.filter((i) => (i.type || "post") === "post" && i.content);
      const keep = posts
        .filter((i) => isAsk(i.content, i.author?.info))
        .map((i) => toProspect(i, r.id))
        .filter((p) => p.external_id);
      let fresh = [];
      if (keep.length) {
        const { data } = await db().from("prospects").upsert(keep, { onConflict: "bot,external_id", ignoreDuplicates: true }).select("id, name");
        fresh = data || [];
      }
      added += fresh.length;
      const ok = run.status === "SUCCEEDED" || posts.length > 0;
      const cost = Number(run.usageTotalUsd) || posts.length * PRICE_PER_POST;
      await db()
        .from("lead_bot_runs")
        .update({
          status: ok ? "done" : "failed",
          found: posts.length,
          added: fresh.length,
          cost_usd: cost,
          error: ok ? null : `Apify run ${String(run.status).toLowerCase()}`,
          finished_at: new Date().toISOString(),
        })
        .eq("id", r.id);
      if (fresh.length) {
        await pushTo(await leadListeners(), {
          title: `💼 ${fresh.length} new LinkedIn ${fresh.length === 1 ? "lead" : "leads"}`,
          body: `${fresh
            .slice(0, 3)
            .map((p) => p.name)
            .join(", ")}${fresh.length > 3 ? ` +${fresh.length - 3} more` : ""} — asking for an agency on LinkedIn.`,
          url: "/bots/linkedin",
          tag: `linkedin-${r.id}`,
        });
      }
    } catch (e) {
      await db()
        .from("lead_bot_runs")
        .update({ status: "failed", error: String(e.message).slice(0, 300), finished_at: new Date().toISOString() })
        .eq("id", r.id);
    }
  }
  return { synced: runs.length, added };
}

/** Cron: collect results, and start the daily run when it's on and the last one is 20+ hours old. */
export async function linkedinCron() {
  const synced = await syncLinkedinRuns().catch((e) => ({ error: e.message }));
  const cfg = await linkedinConfig();
  if (!cfg.auto || cfg.migration || !hasToken()) return { linkedin: synced };
  const { data: last } = await db().from("lead_bot_runs").select("created_at").eq("bot", "linkedin").order("created_at", { ascending: false }).limit(1);
  if (last?.[0] && Date.now() - new Date(last[0].created_at).getTime() < 20 * 3600e3) return { linkedin: synced };
  return { linkedin: { ...synced, started: await startLinkedinRun(null, { auto: true }) } };
}

/** Apify's spend this month vs the plan's limit: { used, limit } or null. */
export async function apifyUsage() {
  if (!hasToken()) return null;
  try {
    const { data } = await apify("/users/me/limits");
    return { used: Number(data?.current?.monthlyUsageUsd) || 0, limit: Number(data?.limits?.maxMonthlyUsageUsd) || 0 };
  } catch {
    return null;
  }
}

/** Page data: { runs, prospects, counts } */
export async function linkedinPage(show = "new") {
  const [{ data: runs, error }, { data: prospects }, ...counts] = await Promise.all([
    db()
      .from("lead_bot_runs")
      .select("id, status, queries, found, added, cost_usd, error, auto, created_at, finished_at, by:members!lead_bot_runs_created_by_fkey(name)")
      .eq("bot", "linkedin")
      .order("created_at", { ascending: false })
      .limit(10),
    db()
      .from("prospects")
      .select("id, name, headline, profile_url, post_url, post_text, posted_at, likes, comments, status, lead_id, created_at")
      .eq("bot", "linkedin")
      .eq("status", show)
      .order("posted_at", { ascending: false, nullsFirst: false })
      .limit(200),
    ...["new", "lead", "skipped"].map((s) => db().from("prospects").select("id", { count: "exact", head: true }).eq("bot", "linkedin").eq("status", s)),
  ]);
  if (error) return { migration: true, runs: [], prospects: [], counts: {} };
  return { runs: runs || [], prospects: prospects || [], counts: { new: counts[0].count || 0, lead: counts[1].count || 0, skipped: counts[2].count || 0 } };
}
