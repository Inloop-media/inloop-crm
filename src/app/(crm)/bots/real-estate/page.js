import Link from "next/link";
import { PageTop } from "@/components/Desk";
import { ReraCheckButton, ReraCard, ReraRuns } from "@/components/ReraBot";
import { requireMember } from "@/lib/auth";
import { canCreateLead, canUseLeadBots } from "@/lib/permissions";
import { CITIES, MIGRATION, reraPage } from "@/lib/rera";

const nowMs = () => Date.now();

export const metadata = { title: "Real estate leads" };
// "Check now" runs in the background of its server action — the UP register is slow
export const maxDuration = 300;

const TABS = [
  ["new", "New"],
  ["lead", "Made lead"],
  ["skipped", "Skipped"],
];

export default async function RealEstatePage({ searchParams }) {
  const me = await requireMember(canUseLeadBots);
  const sp = (await searchParams) || {};
  const show = TABS.some(([k]) => k === sp.show) ? sp.show : "new";
  const city = CITIES.includes(sp.city) ? sp.city : "";
  const page = await reraPage(show);
  const list = city ? page.prospects.filter((p) => p.location === city) : page.prospects;
  const running = page.runs.some((r) => r.status === "running" && nowMs() - new Date(r.created_at).getTime() < 10 * 60e3);
  const href = (o) => {
    const q = new URLSearchParams(Object.entries({ show: show === "new" ? "" : show, city, ...o }).filter(([, v]) => v));
    return `/bots/real-estate${q.size ? `?${q}` : ""}`;
  };

  return (
    <div className="page">
      <PageTop
        title="Real estate leads"
        sub="Projects just registered on RERA in Noida, Ghaziabad, Gurugram and Faridabad — a project can't be advertised before this, so its marketing starts now."
        right={!page.migration && <ReraCheckButton running={running} />}
      />
      {page.migration ? (
        <p className="card rise p-6 text-[13px] text-muted">{MIGRATION}</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0">
            <nav className="rise mb-3 flex flex-wrap items-center gap-1.5">
              {TABS.map(([k, label]) => (
                <Link
                  key={k}
                  href={href({ show: k === "new" ? "" : k })}
                  className={`rounded-full px-3 py-1.5 text-[13px] ${show === k ? "bg-ink text-panel" : "bg-panel-2 text-muted hover:text-ink"}`}
                >
                  {label} <span className="tabular-nums opacity-70">{page.counts[k] || 0}</span>
                </Link>
              ))}
              <span className="mx-1 hidden h-5 w-px bg-line sm:block" />
              {["", ...CITIES].map((c) => (
                <Link key={c || "all"} href={href({ city: c })} className={`rounded-full px-3 py-1.5 text-[12.5px] ${city === c ? "bg-brand/12 text-brand" : "text-muted hover:text-ink"}`}>
                  {c || "All cities"}
                </Link>
              ))}
            </nav>
            {list.length ? (
              <ul className="flex flex-col gap-3">
                {list.map((p) => (
                  <ReraCard key={p.id} p={p} canLead={canCreateLead(me)} />
                ))}
              </ul>
            ) : (
              <p className="card rise p-6 text-[13px] text-muted">
                {show === "new"
                  ? running
                    ? "Checking RERA… new projects show up here in 2–3 minutes."
                    : "Nothing new. It checks by itself every Monday and Thursday morning — or press Check now."
                  : "Nothing here."}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-5">
            <section className="card rise p-5 text-[12.5px] leading-relaxed text-muted">
              <h2 className="mb-1 text-[15px] font-medium text-ink">How it works</h2>
              Reads the UP and Haryana RERA registers every Monday and Thursday, keeps projects registered in the last two months in these four cities (not government bodies), and picks up the
              builder&apos;s email and phone from the project&apos;s public RERA page. Free — no Apify.
            </section>
            <ReraRuns runs={page.runs} />
          </div>
        </div>
      )}
    </div>
  );
}
