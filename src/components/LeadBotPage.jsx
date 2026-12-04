// One lead bot's page (LinkedIn, Reddit): what it found, its settings and its recent searches. Server component.
import Link from "next/link";
import { PageTop } from "@/components/Desk";
import { LinkedinRunButton, LinkedinSettings, LinkedinRuns, ProspectCard } from "@/components/LinkedinBot";
import { requireMember } from "@/lib/auth";
import { canCreateLead, canUseLeadBots } from "@/lib/permissions";
import { BOTS, MIGRATION, RUNS_PER_DAY, SINCE, apifyUsage, botConfig, botCost, botPage, hasToken, syncBotRuns } from "@/lib/leadBots";

const TABS = [
  ["new", "New"],
  ["lead", "Made lead"],
  ["skipped", "Skipped"],
];

export default async function LeadBotPage({ bot, title, sub, searchParams }) {
  const me = await requireMember(canUseLeadBots);
  const b = BOTS[bot];
  const sp = (await searchParams) || {};
  const show = TABS.some(([k]) => k === sp.show) ? sp.show : "new";
  await syncBotRuns().catch(() => {});
  const [cfg, page, usage] = await Promise.all([botConfig(bot), botPage(bot, show), apifyUsage()]);
  const running = page.runs.some((r) => r.status === "running");
  const perRun = botCost(bot, cfg).perRun.toFixed(2);

  return (
    <div className="page">
      <PageTop
        title={title}
        sub={sub}
        right={
          <>
            {usage && (
              <span className="rounded-full bg-panel-2 px-3 py-1.5 text-[12px] text-muted" title="Apify spend this month (all bots)">
                Apify ${usage.used.toFixed(2)}
                {usage.limit ? ` of $${usage.limit.toFixed(0)}` : ""} used
              </span>
            )}
            {hasToken() && !page.migration && <LinkedinRunButton running={running} bot={bot} />}
          </>
        }
      />

      {!hasToken() ? (
        <div className="card rise p-6 text-[13px] leading-relaxed text-muted">
          <p className="text-[14px] font-medium text-ink">Connect Apify to turn this on</p>
          <p className="mt-1">
            Make a free account on apify.com with the tech@ email, copy the API token (Settings → API &amp; Integrations), and add it in Vercel as{" "}
            <code className="rounded bg-panel-2 px-1">APIFY_TOKEN</code>. Then redeploy.
          </p>
        </div>
      ) : page.migration || cfg.migration ? (
        <p className="card rise p-6 text-[13px] text-muted">{MIGRATION}</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0">
            <nav className="rise mb-3 flex gap-1.5">
              {TABS.map(([k, label]) => (
                <Link key={k} href={k === "new" ? b.path : `${b.path}?show=${k}`} className={`rounded-full px-3 py-1.5 text-[13px] ${show === k ? "bg-ink text-panel" : "bg-panel-2 text-muted hover:text-ink"}`}>
                  {label} <span className="tabular-nums opacity-70">{page.counts[k] || 0}</span>
                </Link>
              ))}
            </nav>
            {page.prospects.length ? (
              <ul className="flex flex-col gap-3">
                {page.prospects.map((p) => (
                  <ProspectCard key={p.id} p={p} canLead={canUseLeadBots(me)} canOpenLeads={canCreateLead(me)} />
                ))}
              </ul>
            ) : (
              <p className="card rise p-6 text-[13px] text-muted">
                {show === "new" ? (running ? `Searching ${b.label}… new people show up here in a minute or two.` : "Nothing new. Press Run now, or turn on Run by itself.") : "Nothing here."}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-5">
            <LinkedinSettings
              cfg={{ keywords: cfg.keywords, maxPosts: cfg.maxPosts, since: cfg.since, auto: cfg.auto, runsPerDay: cfg.runsPerDay || 1, cap: cfg.cap }}
              since={SINCE}
              perRun={perRun}
              bot={bot}
              price={b.price}
              runsPerDay={RUNS_PER_DAY}
            />
            <LinkedinRuns runs={page.runs} />
          </div>
        </div>
      )}
    </div>
  );
}
