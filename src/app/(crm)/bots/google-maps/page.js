import Link from "next/link";
import { PageTop } from "@/components/Desk";
import { MapsResults, MapsRuns, MapsSearch } from "@/components/MapsBot";
import { requireMember } from "@/lib/auth";
import { canCreateLead, canUseLeadBots } from "@/lib/permissions";
import { BOTS, apifyUsage, hasToken, mapsPage, syncBotRuns } from "@/lib/leadBots";

export const metadata = { title: "Google Maps leads" };

const TABS = [
  ["new", "New"],
  ["lead", "Made lead"],
  ["skipped", "Skipped"],
];

export default async function GoogleMapsBotPage({ searchParams }) {
  const me = await requireMember(canUseLeadBots);
  const sp = (await searchParams) || {};
  const show = TABS.some(([k]) => k === sp.show) ? sp.show : "new";
  await syncBotRuns().catch(() => {});
  const [page, usage] = await Promise.all([mapsPage(show, sp.run || "latest"), apifyUsage()]);
  const running = page.runs.some((r) => r.status === "running");
  const b = BOTS.maps;
  const url = (p) => `${b.path}?${new URLSearchParams(Object.entries({ show, run: page.run, ...p }).filter(([k, v]) => v && !(k === "show" && v === "new")))}`;
  const searches = page.runs.filter((r) => r.status === "done");
  const label = (r) => `${r.queries?.[0] || "—"} · ${r.queries?.[1] || "—"}`;
  const current = searches.find((r) => r.id === page.run);

  return (
    <div className="page">
      <PageTop
        title="Google Maps leads"
        sub="Pick a category and an area — get businesses with their phone, email, website and location."
        right={
          usage && (
            <span className="rounded-full bg-panel-2 px-3 py-1.5 text-[12px] text-muted" title="Apify spend this month (all bots)">
              Apify ${usage.used.toFixed(2)}
              {usage.limit ? ` of $${usage.limit.toFixed(0)}` : ""} used
            </span>
          )
        }
      />

      {!hasToken() ? (
        <p className="card rise p-6 text-[13px] text-muted">
          Add <code className="rounded bg-panel-2 px-1">APIFY_TOKEN</code> in Vercel to turn this on.
        </p>
      ) : page.migration ? (
        <p className="card rise p-6 text-[13px] text-muted">{page.migration}</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-4">
            <MapsSearch running={running} price={b.price} contactPrice={b.contactPrice} startFee={b.startFee} />
            <nav className="rise flex gap-1.5">
              {TABS.map(([k, name]) => (
                <Link key={k} href={url({ show: k })} className={`rounded-full px-3 py-1.5 text-[13px] ${show === k ? "bg-ink text-panel" : "bg-panel-2 text-muted hover:text-ink"}`}>
                  {name} <span className="tabular-nums opacity-70">{page.counts[k] || 0}</span>
                </Link>
              ))}
            </nav>
            {/* one search at a time: the latest by default, so its export has only its own businesses */}
            {searches.length > 0 && (
              <div className="rise -mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px]">
                <span className="text-muted">Search:</span>
                {searches.slice(0, 8).map((r) => (
                  <Link key={r.id} href={url({ run: r.id })} className={`rounded-full px-2.5 py-1 ${page.run === r.id ? "bg-[var(--color-brand)] text-white" : "bg-panel-2 text-muted hover:text-ink"}`}>
                    {label(r)} <span className="opacity-70">({r.added})</span>
                  </Link>
                ))}
                <Link href={url({ run: "all" })} className={`rounded-full px-2.5 py-1 ${page.run === "all" ? "bg-[var(--color-brand)] text-white" : "bg-panel-2 text-muted hover:text-ink"}`}>
                  All searches
                </Link>
              </div>
            )}
            {page.prospects.length ? (
              <MapsResults rows={page.prospects} show={show} canOpenLeads={canCreateLead(me)} file={current ? label(current) : "all-searches"} />
            ) : (
              <p className="card rise p-6 text-[13px] text-muted">{show === "new" ? (running ? "Searching… businesses show up here in a minute or two." : "Nothing yet. Start a search above.") : "Nothing here."}</p>
            )}
          </div>
          <MapsRuns runs={page.runs} />
        </div>
      )}
    </div>
  );
}
