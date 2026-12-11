import "server-only";
// Lead bots: find people who are asking for an agency themselves — on LinkedIn and on Reddit — so the team
// talks to people who already want one (not cold calls). Both run on Apify (no login of ours, so no account
// is at risk). "Run now" or the schedule starts a run; when it finishes Apify calls /api/cron/leadbots back
// and the good posts land in `prospects` right away ("Make lead" turns one into a normal lead).
// Each run has a spending cap, and the page shows what a month will cost.
import { db } from "@/lib/supabase/server";
import { pushTo } from "@/lib/push";
import { listGroups } from "@/lib/leads";
import { headIdsOf } from "@/lib/groups";

const API = "https://api.apify.com/v2";
export const MIGRATION = "Run migration 041_linkedin_bot.sql in Supabase first.";
/** "Run now" waits this long after the last search (it would only read the same posts again). */
export const GAP_HOURS = 4;
export const hasToken = () => Boolean(process.env.APIFY_TOKEN);
export const SINCE = [
  ["24h", "Last 24 hours"],
  ["week", "Last 7 days"],
  ["month", "Last 30 days"],
];
export const RUNS_PER_DAY = [1, 2, 3];

const cleanUrl = (u) => String(u || "").split("?")[0];

/* ------------------------------ Filter ------------------------------ */

// Someone asking for an agency (within a few words): "looking for a digital marketing agency", "can anyone
// recommend a branding studio"… — or for someone to run their social media / ads / website for them.
const WHAT = "(?:agency|agencies|studio|studios|firm|production house)";
const ASK_WORDS = "(?:looking for|look(?:ing)? out for|in search of|searching for|seeking|need(?:ed|s)?|require[sd]?|want(?:ed)?|hiring|recommend(?:ation)?s?|suggest(?:ion)?s?|referrals?|anyone (?:know|have|recommend)|can anyone|who can|help me find)";
const ASK = new RegExp(`\\b${ASK_WORDS}\\b[^.?!\\n]{0,60}?\\b${WHAT}`, "i");
const ASK_SOMEONE = new RegExp(
  `\\b${ASK_WORDS}\\b[^.?!\\n]{0,40}?\\b(?:someone|somebody|a team|people)\\b[^.?!\\n]{0,20}?\\b(?:to |who (?:can|could|will) )(?:handle|manage|run|take care of|grow|do|build|make|shoot|create)\\b[^.?!\\n]{0,30}?\\b(?:social media|instagram|insta|marketing|ads|website|web ?site|content|branding|reels|videos?|shoot)`,
  "i",
);
// …and not someone selling their own services, thanking a client, or sharing an article
const OFFER =
  /\b(we offer|we provide|we deliver|we specialize|our services|our agency|our team (?:can|will)|i help|we help|let me help|i offer|i provide|i can help|dm (?:me|us)(?: for| to| now)?|inbox (?:me|us)|hire me|available for (?:freelance|work|new|projects)|open to work|check out (?:my|our)|my portfolio|book a (?:free )?(?:call|consultation)|let'?s connect if|i'?m a (?:freelance|designer|developer|marketer|digital)|i am a (?:freelance|designer|developer|marketer|digital)|we'?re an? (?:agency|studio)|for choosing|ready to grow|grow your business|package|free audit|limited budget|starting at|per month only|link in (?:bio|comments)|looking for the best|top \d+|best [^.]{0,30} agencies|for your (?:business|brand|clinic|company|startup)|your business|let'?s understand|what'?s the difference|difference between|here'?s how|tips to|key takeaways|how (?:do|did) (?:you|i|we) (?:find|get|land) (?:clients|customers)|\[for hire\]|for hire\b)\b/i;
// …and not a job opening or a recruiter's post — we want clients, not jobs
const JOB =
  /\b(part[- ]?time|full[- ]?time|internship|intern\b|job (?:opening|role|post)|it'?s a (?:part|full)|vacancy|vacancies|salary|stipend|ctc|lpa|per hour|hourly|send (?:your )?(?:cv|resume)|share (?:your )?(?:cv|resume)|apply (?:now|here|at|via)|how to apply|years? of experience|yrs? exp|responsible for\s*:|responsibilities|requirements\s*:|qualifications|job description|jd\b|we'?re hiring|we are hiring|#hiring|#jobs?|open (?:role|position)s?|position\s*:|role\s*:|work from home|wfh|remote (?:job|role|position)|candidates?|opportunit(?:y|ies) (?:for|in)|senior[- ](?:level|commercial) (?:roles?|opportunit)|next (?:career )?move|recruit(?:er|ing|ment)|headhunt(?:er|ing)?|talent acquisition|join (?:our|my) team)\b/i;

/** "Need a designer? Need a video editor? Need ads?" — a list of needs is an ad, not someone asking. */
const salesList = (t) => (t.match(/\bneed (?:a|an|someone)\b[^?\n]{0,40}\?/gi) || []).length >= 2;

// The person themselves (or their client) needs one — not a story, a listicle or an ad
const GENUINE =
  /(?:\b(?:we|i|we'?re|i'?m|we are|i am|our (?:client|company|brand|startup|team|business|firm)|one of our clients|my (?:client|company|brand|startup|business))\s+(?:is |are |am )?(?:currently |actively |urgently )?(?:looking|searching|seeking|in search|in need|need|require|want|hiring)|\b(?:can|could|does|do) (?:anyone|anybody|someone|you)\b|\bany(?:one)? (?:recommend|suggest)|\brecommendations?\b|\bplease (?:recommend|suggest)|\bsuggest (?:me )?(?:a|an|some|good|any)\b|^\W*(?:\[[^\]]{1,20}\]\s*)?(?:looking|searching) for (?:a|an|someone|good)\b|^\W*(?:\[[^\]]{1,20}\]\s*)?need (?:a|an|someone|help)\b)/im;
// "Looking for a digital marketing agency?" — a question to the reader is an ad
const RHETORICAL = new RegExp(`\\b(?:looking for|need|searching for|want|struggling to find)\\b[^.?!\\n]{0,60}?\\b${WHAT}[^.?!\\n]*\\?`, "i");
// Profiles that sell marketing themselves (their own headline says so)
const SELLER =
  /(digital marketing|marketing (?:specialist|consultant|expert|strategist|manager|agency|professional)|performance marketing|media buyer|social media (?:manager|marketer|specialist|strategist)|\bseo\b|ads (?:specialist|expert|manager)|meta ads|google ads|growth (?:marketer|hacker|partner)|web (?:developer|designer)|full[- ]?stack|ui\/?ux|graphic designer|video editor|creative (?:strategist|director)|content (?:creator|strategist)|brand strateg|gtm|agency (?:owner|founder)|founder (?:of|@|at) [^|]*(?:media|digital|marketing|studio|agency|creative)|\bagency\b|recruit|talent acquisition|headhunt)/i;

/** Is this post someone asking for an agency (not someone selling, a story, an article, a job or a recruiter)? */
export const isAsk = (text, headline = "") => {
  const t = String(text || "");
  if (!(ASK.test(t) || ASK_SOMEONE.test(t)) || !GENUINE.test(t)) return false;
  if (OFFER.test(t) || JOB.test(t) || salesList(t)) return false;
  if (RHETORICAL.test(t) && !/\b(?:can|could|does) (?:anyone|anybody)|\bany(?:one)? (?:recommend|suggest)/i.test(t)) return false;
  return !SELLER.test(String(headline || ""));
};

/* ------------------------------ The bots ------------------------------ */

export const BOTS = {
  linkedin: {
    label: "LinkedIn",
    path: "/bots/linkedin",
    actor: "harvestapi~linkedin-post-search",
    price: 0.002, // USD a post, free plan
    emoji: "💼",
    defaults: {
      keywords: [
        "looking for digital marketing agency",
        "looking for social media agency",
        "recommend marketing agency",
        "looking for branding agency",
        "recommend creative agency",
        "looking for website development agency",
        "looking for performance marketing agency",
        "need video production agency",
        "looking for content creation agency",
        "need someone to handle our social media",
      ],
      maxPosts: 10,
      since: "24h",
      auto: false,
      runsPerDay: 1,
      cap: 0.5,
    },
    input: (cfg, keywords) => ({ searchQueries: keywords, maxPosts: cfg.maxPosts, postedLimit: cfg.since || "24h", sortBy: "date", profileScraperMode: "short" }),
    /** Apify's items → prospects (only the ones asking for an agency). */
    pick: (items, runId) =>
      items
        .filter((i) => (i.type || "post") === "post" && i.content)
        .map((i) => ({ i, text: String(i.content) }))
        .filter(({ i, text }) => isAsk(text, i.author?.info))
        .map(({ i, text }) => {
          const a = i.author || {};
          return {
            bot: "linkedin",
            external_id: String(i.id || i.linkedinUrl || "").slice(0, 200),
            name: String(a.name || "").slice(0, 200),
            headline: String(a.info || "").slice(0, 400),
            profile_url: cleanUrl(a.linkedinUrl).slice(0, 500),
            post_url: cleanUrl(i.linkedinUrl).slice(0, 500),
            post_text: text.slice(0, 5000),
            posted_at: i.postedAt?.date || (i.postedAt?.timestamp ? new Date(i.postedAt.timestamp).toISOString() : null),
            likes: Number(i.engagement?.likes) || 0,
            comments: Number(i.engagement?.comments) || 0,
            run_id: runId,
          };
        }),
    countable: (items) => items.filter((i) => (i.type || "post") === "post" && i.content).length,
  },
  reddit: {
    label: "Reddit",
    path: "/bots/reddit",
    // Searches Reddit without a Reddit login (the old trudax actor started asking for one)
    actor: "automation-lab~reddit-scraper",
    price: 0.00115, // USD a post, free plan
    startFee: 0.003, // USD a run
    emoji: "🟠",
    defaults: {
      keywords: [
        "looking for marketing agency",
        "looking for social media agency",
        "recommend a branding agency",
        "need a creative agency",
        "looking for a video production agency",
        "need someone to manage our social media",
        "looking for agency for my startup",
        "recommend digital marketing agency india",
      ],
      maxPosts: 15,
      since: "week",
      auto: false,
      runsPerDay: 1,
      cap: 0.5,
    },
    input: (cfg, keywords) => ({
      searchQueries: keywords,
      sort: "new",
      timeFilter: { "24h": "day", week: "week", month: "month" }[cfg.since] || "week",
      postedAfter: { "24h": "24 hours", week: "7 days", month: "30 days" }[cfg.since] || "7 days",
      maxPostsPerSource: cfg.maxPosts,
      includeComments: false,
      includeNsfw: false,
      deduplicatePosts: true,
    }),
    pick: (items, runId) =>
      items
        .filter((i) => (i.type || "post") === "post" && (i.title || i.selfText))
        .map((i) => ({ i, text: [i.title, i.selfText].filter(Boolean).join("\n\n") }))
        .filter(({ text }) => isAsk(text))
        .map(({ i, text }) => ({
          bot: "reddit",
          external_id: String(i.id || i.url || "").slice(0, 200),
          name: i.author && i.author !== "[deleted]" ? `u/${i.author}` : "Reddit user",
          headline: i.subreddit ? `r/${i.subreddit}` : "",
          profile_url: i.author && i.author !== "[deleted]" ? `https://www.reddit.com/user/${i.author}` : "",
          post_url: cleanUrl(i.url || (i.permalink ? `https://www.reddit.com${i.permalink}` : "")).slice(0, 500),
          post_text: text.slice(0, 5000),
          posted_at: i.createdAt || null,
          likes: Number(i.score) || 0,
          comments: Number(i.numComments) || 0,
          run_id: runId,
        })),
    countable: (items) => items.filter((i) => (i.type || "post") === "post").length,
  },
  // Businesses that are running Facebook / Instagram ads right now (Meta Ad Library): they're paying for
  // marketing, so they need creatives. One card per advertiser, not per ad. One Apify run per keyword.
  meta: {
    label: "Meta ads",
    path: "/bots/meta-ads",
    actor: "igolaizola~facebook-ad-library-scraper",
    price: 0.00075, // USD an ad, free plan
    startFee: 0.0075, // USD a run (one run per keyword)
    perKeyword: true,
    emoji: "📣",
    defaults: {
      keywords: ["new launch apartments", "luxury villas", "skincare", "organic food", "cafe", "clothing brand"],
      maxPosts: 40,
      since: "week",
      auto: false,
      runsPerDay: 1,
      cap: 0.3,
      country: "IN",
    },
    input: (cfg, [keyword]) => {
      const days = { "24h": 1, week: 7, month: 30 }[cfg.since] || 7;
      return {
        query: keyword,
        country: cfg.country || "IN",
        category: "all",
        mediaType: "all",
        sortBy: "mostRecent",
        activeStatus: "active",
        maxItems: cfg.maxPosts,
        minDate: new Date(Date.now() - days * 864e5).toISOString().slice(0, 10),
        fetchDetails: false,
      };
    },
    pick: (items, runId, queries = []) => {
      const pages = new Map();
      for (const i of items) {
        const id = String(i.page_id || i.snapshot?.page_id || "");
        if (!id) continue;
        const p = pages.get(id) || { i, ads: 0, start: Infinity, platforms: new Set() };
        p.ads++;
        if (i.start_date && i.start_date < p.start) p.start = i.start_date;
        for (const x of i.publisher_platform || []) p.platforms.add(x);
        pages.set(id, p);
      }
      return [...pages.entries()]
        .map(([id, { i, ads, start, platforms }]) => {
          const sn = i.snapshot || {};
          const name = String(i.page_name || sn.page_name || "").trim();
          const body = String(sn.body?.text || sn.cards?.[0]?.body || "").trim();
          const site = String(sn.link_url || sn.cards?.[0]?.link_url || "").trim();
          return { id, name, body, site, ads, start, platforms, sn };
        })
        // not other agencies advertising their own marketing services
        .filter((p) => p.name && !/\b(marketing agency|digital marketing|social media (?:marketing|management)|\bseo\b|web(?:site)? (?:design|development)|ads agency|lead generation|performance marketing|creative agency|branding agency)\b/i.test(`${p.name} ${p.body}`))
        .map((p) => {
          const where = [...p.platforms].map((x) => x[0] + x.slice(1).toLowerCase()).join(" + ");
          const domain = p.site.replace(/^https?:\/\/(www\.)?/, "").split(/[/?#]/)[0];
          return {
            bot: "meta",
            external_id: p.id.slice(0, 200),
            name: p.name.slice(0, 200),
            headline: [`${p.ads} ${p.ads === 1 ? "ad" : "ads"} running${where ? ` on ${where}` : ""}`, domain].filter(Boolean).join(" · ").slice(0, 400),
            profile_url: String(p.sn.page_profile_uri || "").slice(0, 500),
            post_url: `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&view_all_page_id=${p.id}`,
            post_text: [queries[0] && `Found searching “${queries[0]}”.`, p.body, p.sn.title && `Headline: ${p.sn.title}`, p.site && `Website: ${p.site}`]
              .filter(Boolean)
              .join("\n\n")
              .slice(0, 5000),
            posted_at: Number.isFinite(p.start) ? new Date(p.start * 1000).toISOString() : null,
            likes: p.ads,
            comments: 0,
            run_id: runId,
          };
        });
    },
    countable: (items) => items.length,
  },
  // Businesses on Google Maps: a category in an area ("cafes" in "Noida Sector 18"), up to N of them, with
  // phone, website, address and (from their website) email. Each search is started from the page with its
  // own category / area / number — there are no saved keywords or schedule.
  maps: {
    label: "Google Maps",
    path: "/bots/google-maps",
    actor: "compass~crawler-google-places",
    price: 0.004, // USD a place (Apify free plan)
    contactPrice: 0.002, // USD a place for the email / socials from its website
    startFee: 0.001,
    emoji: "📍",
    manual: true,
    defaults: { keywords: [], maxPosts: 20, since: "week", auto: false, runsPerDay: 1, cap: 1 },
    input: ({ category, area, count, emails }) => ({
      searchStringsArray: [category],
      locationQuery: area,
      maxCrawledPlacesPerSearch: count,
      language: "en",
      // closed places are dropped in pick() — the actor's own filter is a paid add-on
      scrapeContacts: Boolean(emails),
      scrapePlaceDetailPage: false,
      maxImages: 0,
      maxReviews: 0,
    }),
    pick: (items, runId, queries = []) =>
      items
        .filter((i) => i && (i.title || i.name) && !i.permanentlyClosed && !i.temporarilyClosed)
        // no phone number → no use to sales; leave it out
        .filter((i) => String(i.phone || i.phoneUnformatted || "").replace(/\D/g, "").length >= 6)
        .map((i) => {
          const emails = [...new Set([...(i.emails || []), ...(i.contactDetails?.emails || []), i.email].filter(Boolean).map((e) => String(e).trim().toLowerCase()))];
          const phone = String(i.phone || i.phoneUnformatted || "").trim();
          const website = String(i.website || "").trim();
          const address = String(i.address || [i.street, i.city, i.state].filter(Boolean).join(", ") || "").trim();
          const category = String(i.categoryName || (i.categories || [])[0] || "").trim();
          return {
            bot: "maps",
            external_id: String(i.placeId || i.cid || i.url || `${i.title}|${address}`).slice(0, 200),
            name: String(i.title || i.name).slice(0, 200),
            headline: [category, i.city || i.neighborhood].filter(Boolean).join(" · ").slice(0, 400),
            profile_url: website.slice(0, 500),
            post_url: String(i.url || "").slice(0, 500),
            post_text: [queries[0] && queries[1] && `Found searching “${queries[0]}” in ${queries[1]}.`, i.description].filter(Boolean).join("\n\n").slice(0, 5000),
            posted_at: null,
            likes: Number(i.reviewsCount) || 0,
            comments: 0,
            run_id: runId,
            phone: phone.slice(0, 60),
            email: emails.slice(0, 3).join(", ").slice(0, 300),
            website: website.slice(0, 500),
            address: address.slice(0, 500),
            category: category.slice(0, 120),
            rating: Number.isFinite(Number(i.totalScore)) && i.totalScore !== null ? Number(i.totalScore) : null,
            reviews: Number(i.reviewsCount) || 0,
          };
        }),
    countable: (items) => items.length,
  },
};
const botOf = (bot) => BOTS[bot] || null;

/** What a Google Maps search of `count` places costs, roughly (USD). */
export const mapsCost = (count, emails) => BOTS.maps.startFee + count * (BOTS.maps.price + (emails ? BOTS.maps.contactPrice : 0));

/**
 * Start a Google Maps search: { category, area, count, emails }. Returns { ok, id } or { ok: false, error }.
 * The results come back like the other bots' (webhook → syncBotRuns → prospects).
 */
export async function startMapsRun({ category, area, count, emails = true }, byId = null) {
  if (!hasToken()) return { ok: false, error: "Add APIFY_TOKEN in Vercel first." };
  const what = String(category || "").trim().slice(0, 100);
  const where = String(area || "").trim().slice(0, 150);
  const n = Math.min(Math.max(Math.round(Number(count) || 0), 1), 500);
  if (!what) return { ok: false, error: "Write what to search for (e.g. cafes, gyms, dentists)." };
  if (!where) return { ok: false, error: "Write the area (e.g. Noida Sector 18, or South Delhi)." };
  const { data: running } = await db().from("lead_bot_runs").select("id").eq("bot", "maps").eq("status", "running").limit(1);
  if (running?.length) return { ok: false, error: "A search is already running — wait for it to finish." };
  // Searched this before? Google returns the same places first, so ask for that many more — only new ones are kept
  const { data: before } = await db().from("lead_bot_runs").select("queries, found").eq("bot", "maps").eq("status", "done");
  const same = (q) => String(q?.[0] || "").trim().toLowerCase() === what.toLowerCase() && String(q?.[1] || "").trim().toLowerCase() === where.toLowerCase();
  const seen = (before || []).filter((r) => same(r.queries)).reduce((a, r) => a + (Number(r.found) || 0), 0);
  const ask = Math.min(500, n + seen);
  if (seen && ask <= seen) return { ok: false, error: `Already searched “${what}” in ${where} as far as it goes (${seen} places). Try a nearby area or another category.` };
  // Spending cap: a little over the expected cost, never above $5 a search (the actor needs at least $0.50)
  const cap = Math.min(5, Math.max(0.5, +(mapsCost(ask, emails) * 1.3 + 0.05).toFixed(2)));
  const hook = Buffer.from(
    JSON.stringify([{ eventTypes: ["ACTOR.RUN.SUCCEEDED", "ACTOR.RUN.FAILED", "ACTOR.RUN.TIMED_OUT", "ACTOR.RUN.ABORTED"], requestUrl: `${process.env.CRM_URL || "https://inloophub.com"}/api/cron/leadbots` }]),
  ).toString("base64");
  try {
    const { data: run } = await apify(`/acts/${BOTS.maps.actor}/runs?maxTotalChargeUsd=${cap}&webhooks=${encodeURIComponent(hook)}`, {
      method: "POST",
      body: JSON.stringify(BOTS.maps.input({ category: what, area: where, count: ask, emails })),
    });
    const { data, error } = await db()
      .from("lead_bot_runs")
      .insert({ bot: "maps", apify_run_id: run.id, dataset_id: run.defaultDatasetId, queries: [what, where, String(n)], created_by: byId })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { ok: true, id: data.id };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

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

/** Why a run failed, in Apify's words: its status message, or the last error lines of its log. */
async function whyFailed(run) {
  const status = `Apify run ${String(run.status).toLowerCase()}`;
  try {
    const res = await fetch(`${API}/logs/${run.id}`, { headers: { Authorization: `Bearer ${process.env.APIFY_TOKEN}` }, cache: "no-store" });
    const lines = (await res.text())
      .split("\n")
      .map((l) => l.replace(/^\S+Z\s+/, "").trim())
      .filter((l) => /error|fail|invalid|must|not allowed|blocked|denied|limit/i.test(l));
    const msg = [run.statusMessage, ...lines.slice(-2)].filter(Boolean).join(" · ");
    return `${status}${msg ? `: ${msg}` : ""}`.slice(0, 500);
  } catch {
    return `${status}${run.statusMessage ? `: ${run.statusMessage}` : ""}`.slice(0, 500);
  }
}

/** A bot's settings (defaults filled in). */
export async function botConfig(bot) {
  const b = botOf(bot);
  const { data, error } = await db().from("bot_config").select("settings").eq("bot", bot).maybeSingle();
  if (error) return { ...b.defaults, migration: true };
  return { ...b.defaults, ...(data?.settings || {}) };
}

/** Rough cost of one run, and of a month at the chosen schedule. */
export function botCost(bot, cfg) {
  const n = (cfg.keywords || []).length;
  const perRun = n * (Number(cfg.maxPosts) || 0) * BOTS[bot].price + (BOTS[bot].startFee || 0) * (BOTS[bot].perKeyword ? n : 1);
  return { perRun, perMonth: cfg.auto ? perRun * (Number(cfg.runsPerDay) || 1) * 30 : 0 };
}

/* ------------------------------ Runs ------------------------------ */

/** Start a search on Apify. Returns { ok, id } or { ok: false, error }. */
export async function startBotRun(bot, byId = null, { auto = false } = {}) {
  const b = botOf(bot);
  if (!b) return { ok: false, error: "Unknown bot." };
  if (!hasToken()) return { ok: false, error: "Add APIFY_TOKEN in Vercel first." };
  const cfg = await botConfig(bot);
  if (cfg.migration) return { ok: false, error: MIGRATION };
  const keywords = (cfg.keywords || [])
    .map((k) => String(k).trim())
    .filter(Boolean)
    .slice(0, 20);
  if (!keywords.length) return { ok: false, error: "Add at least one keyword." };
  const { data: running } = await db().from("lead_bot_runs").select("id").eq("bot", bot).eq("status", "running").limit(1);
  if (running?.length) return { ok: false, error: "A search is already running — wait for it to finish." };
  // Searching again soon after just reads (and pays for) the same posts
  if (!auto) {
    const { data: last } = await db().from("lead_bot_runs").select("created_at").eq("bot", bot).neq("status", "failed").order("created_at", { ascending: false }).limit(1);
    const since = last?.[0] ? Date.now() - new Date(last[0].created_at).getTime() : Infinity;
    if (since < GAP_HOURS * 3600e3) {
      const m = Math.round(since / 60000);
      const ago = m < 60 ? `${m} min` : `${Math.round(m / 60)}h`;
      return { ok: false, error: `Already searched ${ago} ago — it'd read the same posts again. Try again in a few hours.` };
    }
  }
  const maxPosts = Math.min(Math.max(Number(cfg.maxPosts) || b.defaults.maxPosts, 1), 100);
  const input = b.perKeyword ? null : b.input({ ...cfg, maxPosts }, keywords);
  const cap = Math.min(Math.max(Number(cfg.cap) || 0.5, 0.05), 5);
  // When the run ends Apify tells us, so the results show up at once (not at the next check)
  const hook = Buffer.from(
    JSON.stringify([{ eventTypes: ["ACTOR.RUN.SUCCEEDED", "ACTOR.RUN.FAILED", "ACTOR.RUN.TIMED_OUT", "ACTOR.RUN.ABORTED"], requestUrl: `${process.env.CRM_URL || "https://inloophub.com"}/api/cron/leadbots` }]),
  ).toString("base64");
  const start = async (inp, queries, capUsd) => {
    const { data: run } = await apify(`/acts/${b.actor}/runs?maxTotalChargeUsd=${capUsd}&webhooks=${encodeURIComponent(hook)}`, { method: "POST", body: JSON.stringify(inp) });
    const { data, error } = await db()
      .from("lead_bot_runs")
      .insert({ bot, apify_run_id: run.id, dataset_id: run.defaultDatasetId, queries, auto, created_by: byId })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return data.id;
  };
  try {
    // One search at a time for actors that take a single keyword; the cap is shared between them
    if (b.perKeyword) {
      const ids = [];
      for (const k of keywords) ids.push(await start(b.input({ ...cfg, maxPosts }, [k]), [k], Math.max(0.05, +(cap / keywords.length).toFixed(2))));
      return { ok: true, id: ids[0] };
    }
    return { ok: true, id: await start(input, keywords, cap) };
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

const digits = (v) => String(v || "").replace(/\D/g, "").slice(-10);

/**
 * Google Maps results → only businesses we don't have yet: not found by an earlier search (made lead, skipped
 * or still new), not already a lead in the CRM (same phone), no repeats within the search. At most `limit`.
 */
async function mapsOnlyNew(rows, limit) {
  const unique = [...new Map(rows.map((p) => [p.external_id, p])).values()];
  if (!unique.length) return [];
  const { data: had } = await db().from("prospects").select("external_id").eq("bot", "maps").in("external_id", unique.map((p) => p.external_id));
  const old = new Set((had || []).map((x) => x.external_id));
  const phones = [...new Set(unique.map((p) => digits(p.phone)).filter((d) => d.length >= 6))];
  const known = new Set();
  // leads already in the CRM with one of these numbers (phones are stored in many formats, so match the last 10 digits)
  for (let i = 0; i < phones.length; i += 50) {
    const batch = phones.slice(i, i + 50);
    const { data } = await db().from("leads").select("phone").or(batch.map((d) => `phone.ilike.%${d.slice(-8)}%`).join(","));
    for (const l of data || []) known.add(digits(l.phone));
  }
  const seenPhone = new Set();
  return unique
    .filter((p) => {
      const d = digits(p.phone);
      if (old.has(p.external_id) || known.has(d) || seenPhone.has(d)) return false;
      seenPhone.add(d);
      return true;
    })
    .slice(0, limit);
}

/** Collect finished runs of every bot: keep the posts that ask for an agency, skip ones we already have. Safe to call often. */
export async function syncBotRuns() {
  if (!hasToken()) return { synced: 0 };
  const { data: runs, error } = await db().from("lead_bot_runs").select("id, bot, apify_run_id, dataset_id, queries, created_at").in("bot", Object.keys(BOTS)).eq("status", "running");
  if (error || !runs?.length) return { synced: 0 };
  let added = 0;
  for (const r of runs) {
    const b = botOf(r.bot);
    try {
      const { data: run } = await apify(`/actor-runs/${r.apify_run_id}`);
      if (["READY", "RUNNING"].includes(run.status)) {
        // Over an hour and still going: give up on it
        if (Date.now() - new Date(r.created_at).getTime() < 3600e3) continue;
      }
      const items = ["SUCCEEDED", "TIMED-OUT", "ABORTED"].includes(run.status) ? await apify(`/datasets/${r.dataset_id || run.defaultDatasetId}/items?clean=true&format=json&limit=3000`) : [];
      const list = Array.isArray(items) ? items : [];
      const found = b.countable(list);
      let keep = b.pick(list, r.id, r.queries || []).filter((p) => p.external_id);
      if (r.bot === "maps") keep = await mapsOnlyNew(keep, Number(r.queries?.[2]) || keep.length);
      let fresh = [];
      if (keep.length) {
        const { data } = await db().from("prospects").upsert(keep, { onConflict: "bot,external_id", ignoreDuplicates: true }).select("id, name");
        fresh = data || [];
      }
      added += fresh.length;
      const ok = run.status === "SUCCEEDED" || found > 0;
      const cost = Number(run.usageTotalUsd) || found * b.price;
      // Only the first caller (cron, webhook or the page) records it
      const { data: claimed } = await db()
        .from("lead_bot_runs")
        .update({
          status: ok ? "done" : "failed",
          found,
          added: fresh.length,
          cost_usd: cost,
          error: ok ? null : await whyFailed(run),
          finished_at: new Date().toISOString(),
        })
        .eq("id", r.id)
        .eq("status", "running")
        .select("id");
      if (fresh.length && claimed?.length) {
        await pushTo(await leadListeners(), {
          title: `${b.emoji} ${fresh.length} new ${b.label} ${fresh.length === 1 ? "lead" : "leads"}`,
          body: `${fresh
            .slice(0, 3)
            .map((p) => p.name)
            .join(", ")}${fresh.length > 3 ? ` +${fresh.length - 3} more` : ""} — ${r.bot === "maps" ? `${r.queries?.[0] || "businesses"} in ${r.queries?.[1] || "the area"}, from Google Maps` : r.bot === "meta" ? `running ads now${r.queries?.[0] ? ` (“${r.queries[0]}”)` : ""}` : `asking for an agency on ${b.label}`}.`,
          url: b.path,
          tag: `${r.bot}-${r.id}`,
        });
      }
    } catch (e) {
      await db()
        .from("lead_bot_runs")
        .update({ status: "failed", error: String(e.message).slice(0, 300), finished_at: new Date().toISOString() })
        .eq("id", r.id)
        .eq("status", "running");
    }
  }
  return { synced: runs.length, added };
}

/** Cron: collect results, and start each bot's scheduled run when it's on and its last run is old enough. */
export async function leadBotsCron() {
  const synced = await syncBotRuns().catch((e) => ({ error: e.message }));
  const started = {};
  if (!hasToken()) return { leadBots: synced };
  for (const bot of Object.keys(BOTS)) {
    if (BOTS[bot].manual) continue; // started from its page only
    const cfg = await botConfig(bot);
    if (!cfg.auto || cfg.migration) continue;
    const every = 24 / Math.min(Math.max(Number(cfg.runsPerDay) || 1, 1), 3);
    const { data: last } = await db().from("lead_bot_runs").select("created_at").eq("bot", bot).order("created_at", { ascending: false }).limit(1);
    if (last?.[0] && Date.now() - new Date(last[0].created_at).getTime() < (every - 1.5) * 3600e3) continue;
    started[bot] = await startBotRun(bot, null, { auto: true });
  }
  return { leadBots: { ...synced, started } };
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
export async function botPage(bot, show = "new") {
  const [{ data: runs, error }, { data: prospects }, ...counts] = await Promise.all([
    db()
      .from("lead_bot_runs")
      .select("id, status, queries, found, added, cost_usd, error, auto, created_at, finished_at, by:members!lead_bot_runs_created_by_fkey(name)")
      .eq("bot", bot)
      .order("created_at", { ascending: false })
      .limit(10),
    db()
      .from("prospects")
      .select("id, bot, name, headline, profile_url, post_url, post_text, posted_at, likes, comments, status, lead_id, created_at")
      .eq("bot", bot)
      .eq("status", show)
      .order("posted_at", { ascending: false, nullsFirst: false })
      .limit(200),
    ...["new", "lead", "skipped"].map((s) => db().from("prospects").select("id", { count: "exact", head: true }).eq("bot", bot).eq("status", s)),
  ]);
  if (error) return { migration: true, runs: [], prospects: [], counts: {} };
  return { runs: runs || [], prospects: prospects || [], counts: { new: counts[0].count || 0, lead: counts[1].count || 0, skipped: counts[2].count || 0 } };
}

/** Google Maps bot page data: { runs, prospects, counts } (migration: true until 047 is run). */
export async function mapsPage(show = "new", run = "latest") {
  const [{ data: runs, error: runsError }, { data: prospects, error }, ...counts] = await Promise.all([
    db()
      .from("lead_bot_runs")
      .select("id, status, queries, found, added, cost_usd, error, auto, created_at, finished_at, by:members!lead_bot_runs_created_by_fkey(name)")
      .eq("bot", "maps")
      .order("created_at", { ascending: false })
      .limit(10),
    db()
      .from("prospects")
      .select("id, name, category, phone, email, website, address, rating, reviews, post_url, post_text, status, lead_id, created_at, run_id")
      .eq("bot", "maps")
      .eq("status", show)
      .order("created_at", { ascending: false })
      .limit(2000),
    ...["new", "lead", "skipped"].map((s) => db().from("prospects").select("id", { count: "exact", head: true }).eq("bot", "maps").eq("status", s)),
  ]);
  if (runsError) return { migration: MIGRATION, runs: [], prospects: [], counts: {} };
  if (error) return { migration: "Run migration 047_maps_bot.sql in Supabase first.", runs: [], prospects: [], counts: {} };
  // Show one search at a time (the latest finished one by default), so each export is only that search's businesses
  const done = (runs || []).filter((r) => r.status === "done");
  const pick = run === "all" ? null : run === "latest" ? done[0]?.id || null : run;
  const rows = pick ? (prospects || []).filter((p) => p.run_id === pick) : prospects || [];
  return { runs: runs || [], prospects: rows, run: pick || "all", counts: { new: counts[0].count || 0, lead: counts[1].count || 0, skipped: counts[2].count || 0 } };
}
