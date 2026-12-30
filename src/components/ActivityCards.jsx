import Link from "next/link";
import { hm, ratingOf, RATINGS } from "@/lib/activityRules";

export function ActivityTop({ eyebrow, title, sub, right }) {
  return (
    <header className="rise mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="min-w-0">
        <p className="text-xs uppercase tracking-[0.16em] text-muted">{eyebrow}</p>
        <h1 className="mt-2 text-[44px] font-light leading-[0.95] tracking-[-0.045em] md:text-[64px]">{title}</h1>
        {sub && <p className="mt-3 max-w-xl text-[13px] text-muted">{sub}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{right}</div>
    </header>
  );
}

/** One bar of the time at the computer: productive, neutral, unproductive, idle — each named with its time below. */
export function TimeBar({ sum }) {
  const parts = [...RATINGS.map((r) => [r.label, { 1: sum.productive, 0: sum.neutral, "-1": sum.unproductive }[r.value], r.tone]), ["Idle", sum.idle, null]];
  return (
    <div>
      <div className="flex h-5 gap-1" aria-hidden="true">
        {parts.filter(([, s]) => s > 0).map(([k, s, tone]) => (
          <div key={k} className={`min-w-1 rounded-full ${tone ? "" : "hatch"}`} style={{ flex: `${s} 0 0%`, background: tone || undefined }} />
        ))}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {parts.map(([k, s, tone]) => (
          <div key={k}>
            <dt className="flex items-center gap-2 text-xs text-muted">
              <span className={`h-2.5 w-2.5 rounded-full ${tone ? "" : "hatch border border-line-strong"}`} style={{ background: tone || undefined }} />
              {k}
            </dt>
            <dd className="mt-1 text-[26px] font-light leading-none tracking-[-0.03em] tabular-nums">{hm(s)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Where the time went: every app and website, longest first. */
export function AppList({ items }) {
  if (!items.length) return <p className="text-[13px] text-muted">Nothing here yet.</p>;
  const most = items[0].s;
  const row = (it) => {
    const r = ratingOf(it.rating);
    return (
      <li key={`${it.kind}|${it.name}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 text-[13px]">
        <span className="truncate">{it.name}</span>
        <span className="text-right tabular-nums">
          <span className="mr-2 text-[11px] text-muted">{r.label}</span>
          {hm(it.s)}
        </span>
        <span className="col-span-2 h-1.5 overflow-hidden rounded-full bg-panel-2">
          <span className="block h-full rounded-full" style={{ width: `${Math.max(1, (it.s / most) * 100)}%`, background: r.tone }} />
        </span>
      </li>
    );
  };
  return (
    <>
      <ul className="space-y-3.5">{items.slice(0, 10).map(row)}</ul>
      {items.length > 10 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-[13px] text-muted hover:text-ink">{items.length - 10} more</summary>
          <ul className="mt-4 space-y-3.5">{items.slice(10).map(row)}</ul>
        </details>
      )}
    </>
  );
}

/** The week, a column a day. Each opens that day. */
export function WeekBars({ days, href }) {
  const most = Math.max(...days.map((d) => d.sum.total), 3600);
  return (
    <ol className="grid grid-cols-7 gap-2">
      {days.map((d) => (
        <li key={d.day}>
          <Link href={href(d.day)} aria-label={`${d.name}: ${d.sum.total ? hm(d.sum.total) : d.away || "no data"}`} className="block rounded-2xl p-1.5 text-center transition hover:bg-panel-2">
            <span className="flex h-36 flex-col justify-end gap-0.5">
              {d.sum.total ? (
                [["hatch", d.sum.idle], [RATINGS[2].tone, d.sum.unproductive], [RATINGS[1].tone, d.sum.neutral], [RATINGS[0].tone, d.sum.productive]]
                  .filter(([, s]) => s > 0)
                  .map(([tone, s]) => <span key={tone} className={`mx-auto block w-full max-w-9 rounded-md ${tone === "hatch" ? "hatch" : ""}`} style={{ height: `${(s / most) * 100}%`, background: tone === "hatch" ? undefined : tone }} />)
              ) : (
                <span className="mx-auto block h-1 w-full max-w-9 rounded-full bg-panel-3" />
              )}
            </span>
            <span className="mt-2 block text-[11px] text-muted">{d.name}</span>
            <span className="block text-[12px] tabular-nums">{d.sum.total ? hm(d.sum.total) : "–"}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

export const Block = ({ title, note, children, className = "" }) => (
  <section className={`card p-6 ${className}`}>
    <h2 className="text-[15px] font-medium">{title}</h2>
    {note && <p className="mt-0.5 text-[12px] text-muted">{note}</p>}
    <div className="mt-5">{children}</div>
  </section>
);

/** Admin only: the three pages of this section. */
export function ActivityTabs({ on }) {
  return (
    <nav className="seg">
      {[["/activity", "Activity"], ["/activity/apps", "Apps"], ["/activity/people", "People"]].map(([href, label]) => (
        <Link key={href} href={href} data-on={on === href} className="seg-item">
          {label}
        </Link>
      ))}
    </nav>
  );
}

export const Before053 = () => <p className="mb-4 rounded-2xl bg-amber-400/10 px-4 py-3 text-sm text-amber-400">Run migration 053 in Supabase to start the trial.</p>;
