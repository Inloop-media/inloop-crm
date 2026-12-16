import Link from "next/link";
import Icon from "@/components/Icon";
import { requireMember } from "@/lib/auth";
import { canSeeReports } from "@/lib/permissions";
import { forViewer, getMonth, getReport, isDay, todayIST } from "@/lib/dailyReport";
import { C, MonthCard, Num, PeopleList, PersonCard, SalesCard, dayBadge, monthName, monthTotals, plural, shift, shiftMonth, time } from "@/components/ReportCards";

const bigDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "UTC" });
const weekday = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" });

export const metadata = { title: "Daily report" };
export const dynamic = "force-dynamic";

// Daily work report. Left: everyone, by team. Right: one person at a time — a big scoreboard of their day,
// one coloured bar of everything open, then what's late, what they did, what's waiting and what's next.
// Sales people get a leads version. "Month" adds up every day saved at 12 AM.

/* ------------------------------ page ------------------------------ */

function Top({ eyebrow, title, sub, right }) {
  return (
    <header className="rise mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="min-w-0">
        <p className="text-xs uppercase tracking-[0.16em] text-muted">{eyebrow}</p>
        <h1 className="mt-2 text-[44px] font-light leading-[0.95] tracking-[-0.045em] md:text-[64px]">{title}</h1>
        {sub && <p className="mt-3 text-[13px] text-muted">{sub}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{right}</div>
    </header>
  );
}

export default async function ReportsPage({ searchParams }) {
  const me = await requireMember(canSeeReports);
  const { view, day: asked, month: askedMonth, team: pickedTeam, only, person } = await searchParams;
  const today = todayIST();
  const isMonth = view === "month";
  const tabs = (
    <nav className="seg">
      <Link href={`/reports${person ? `?person=${person}` : ""}`} data-on={!isMonth} className="seg-item">
        Day
      </Link>
      <Link href={`/reports?view=month${person ? `&person=${person}` : ""}`} data-on={isMonth} className="seg-item">
        Month
      </Link>
    </nav>
  );

  /* ---------- Month ---------- */
  if (isMonth) {
    const month = /^\d{4}-\d{2}$/.test(askedMonth || "") && askedMonth <= today.slice(0, 7) ? askedMonth : today.slice(0, 7);
    const { days, missingTable, rebuilt } = await getMonth(month);
    const people = monthTotals(days, me);
    const picked = people.find((x) => x.id === person) || people[0];
    const href = (q) => `/reports?${new URLSearchParams(Object.entries({ view: "month", month: month === today.slice(0, 7) ? "" : month, person: picked?.id, ...q }).filter(([, v]) => v))}`;
    return (
      <div className="page">
        <Top
          eyebrow="Monthly report"
          title={monthName(month)}
          sub={`${plural(days.length - rebuilt, "day")} saved · each day is saved at 12 AM${rebuilt ? " · sales days before that are rebuilt from lead history" : ""}`}
          right={
            <>
              {tabs}
              <Link href={href({ month: shiftMonth(month, -1) })} className="btn-ghost btn-sm">
                <Icon name="back" size={13} /> {monthName(shiftMonth(month, -1)).split(" ")[0]}
              </Link>
              {month < today.slice(0, 7) && (
                <Link href={href({ month: shiftMonth(month, 1) === today.slice(0, 7) ? "" : shiftMonth(month, 1) })} className="btn-ghost btn-sm">
                  {monthName(shiftMonth(month, 1)).split(" ")[0]} <Icon name="arrow" size={13} />
                </Link>
              )}
            </>
          }
        />
        {missingTable && <p className="mb-4 rounded-2xl bg-amber-400/10 px-4 py-3 text-sm text-amber-400">Run migration 048 in Supabase so each day can be saved.</p>}
        {!people.length ? (
          <div className="card p-10 text-center">
            <p className="text-[22px] font-light tracking-[-0.02em]">Nothing saved in {monthName(month)} yet.</p>
            <p className="mt-2 text-sm text-muted">Each day is saved at 12 AM. The month fills in from there.</p>
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
            <PeopleList people={people} picked={picked.id} href={href} badge={(x, on) => <Num n={x.sales ? x.t.worked : x.t.submitted} tone={C.done} on={on} />} />
            <MonthCard x={picked} month={month} dayHref={(d) => `/reports?day=${d}&person=${picked.id}`} />
          </div>
        )}
      </div>
    );
  }

  /* ---------- Day ---------- */
  const day = isDay(asked) && asked <= today ? asked : today;
  const report = forViewer(await getReport(day), me);
  const everyone = report?.people || [];
  const teams = [...new Set(everyone.map((p) => p.team))];
  const team = teams.includes(pickedTeam) ? pickedTeam : "";
  const attention = only === "attention";
  const shown = everyone.filter((p) => (!team || p.team === team) && (!attention || p.counts.late || p.counts.on_hold || p.sales?.follow_missed.length));
  const picked = shown.find((p) => p.id === person) || shown[0];
  const sum = (k) => everyone.reduce((n, p) => n + (p.counts[k] || 0), 0);
  const href = (q) => {
    const params = new URLSearchParams(Object.entries({ day: day === today ? "" : day, team, only: attention ? "attention" : "", person: picked?.id, ...q }).filter(([, v]) => v));
    return `/reports${params.size ? `?${params}` : ""}`;
  };
  const status = !report ? "No report saved for this day" : report.locked ? `Locked at ${time(report.locked_at)} · no changes after this` : "Live · locks at 8:00 PM";

  return (
    <div className="page">
      <Top
        eyebrow={`Daily report · ${weekday(day)}`}
        title={bigDay(day)}
        sub={
          <span className="inline-flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${report?.locked ? "" : "animate-pulse"}`} style={{ background: report?.locked ? C.todo : C.done }} />
            {status}
          </span>
        }
        right={
          <>
            {tabs}
            <Link href={href({ day: shift(day, -1) })} className="btn-ghost btn-sm">
              <Icon name="back" size={13} /> Previous
            </Link>
            <form action="/reports" className="flex items-center gap-2">
              <input type="date" name="day" defaultValue={day} max={today} className="field w-auto py-1.5 text-sm" />
              {picked && <input type="hidden" name="person" value={picked.id} />}
              <button className="btn-ghost btn-sm">Open</button>
            </form>
            {day < today && (
              <Link href={href({ day: shift(day, 1) === today ? "" : shift(day, 1) })} className="btn-ghost btn-sm">
                Next <Icon name="arrow" size={13} />
              </Link>
            )}
          </>
        }
      />
      {report?.missingTable && <p className="mb-4 rounded-2xl bg-amber-400/10 px-4 py-3 text-sm text-amber-400">Run migration 048 in Supabase so the daily report can be saved. Until then this page is live only.</p>}
      {!report ? (
        <div className="card p-10 text-center">
          <p className="text-[22px] font-light tracking-[-0.02em]">No report for this day.</p>
          <p className="mt-2 text-sm text-muted">Reports are saved from the day this started. Pick another day.</p>
        </div>
      ) : (
        <>
          {/* the whole team, as one big strip of numbers */}
          <section className="card mb-5 grid grid-cols-3 overflow-hidden md:grid-cols-6">
            {[
              ["Sent for review", sum("submitted"), C.done],
              ["Approved", sum("approved"), C.done],
              ["In progress", sum("in_progress"), C.progress],
              ["Late", sum("late"), C.late],
              ["With manager", sum("with_manager"), C.manager],
              ["On hold", sum("on_hold"), C.hold],
            ].map(([l, n, tone], i) => (
              <div key={l} className={`px-5 py-4 ${i % 3 ? "border-l border-line" : ""} ${i >= 3 ? "border-t border-line md:border-t-0" : ""} ${i === 3 ? "md:border-l" : ""}`}>
                <p className="text-[11px] text-muted">{l}</p>
                <p className="mt-1 text-[34px] font-light leading-none tracking-[-0.03em] tabular-nums" style={{ color: n ? tone : undefined, opacity: n ? 1 : 0.3 }}>
                  {n}
                </p>
              </div>
            ))}
          </section>

          <div className="mb-5 flex flex-wrap items-center gap-3">
            <nav className="seg max-w-full overflow-x-auto">
              <Link href={href({ team: "", person: "" })} data-on={!team} className="seg-item whitespace-nowrap">
                Everyone
              </Link>
              {teams.map((x) => (
                <Link key={x} href={href({ team: x, person: "" })} data-on={team === x} className="seg-item whitespace-nowrap">
                  {x}
                </Link>
              ))}
            </nav>
            <Link
              href={href({ only: attention ? "" : "attention", person: "" })}
              className="ml-auto flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs transition"
              style={attention ? { borderColor: C.late, color: C.late, background: `${C.late}14` } : { borderColor: "var(--color-line-strong)", color: "var(--color-muted)" }}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: C.late }} />
              Needs attention only
            </Link>
          </div>

          {shown.length ? (
            <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
              <PeopleList people={shown} picked={picked.id} href={href} badge={dayBadge} />
              {picked.sales ? <SalesCard p={picked} day={day} /> : <PersonCard p={picked} report={report} day={day} />}
            </div>
          ) : (
            <div className="card p-10 text-center text-sm text-muted">Nobody here.</div>
          )}
        </>
      )}
    </div>
  );
}
