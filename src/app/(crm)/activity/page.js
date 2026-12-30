import Link from "next/link";
import { redirect } from "next/navigation";
import Icon from "@/components/Icon";
import ActivityRefresh from "@/components/ActivityRefresh";
import { BreakPicker } from "@/components/ActivityForms";
import { ActivityTabs, ActivityTop, AppList, Before053, Block, TimeBar, WeekBars } from "@/components/ActivityCards";
import { PeopleList } from "@/components/ReportCards";
import { requireMember } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { listMembers } from "@/lib/leads";
import { activityDays, activityRules, canSeeActivityOf, finishedTasks, shiftsOf, trialPeople } from "@/lib/activity";
import { addDays, addUp, BREAKS, hm, istDay, rater, shiftEnd, UNKNOWN_SITE } from "@/lib/activityRules";

export const metadata = { title: "Work activity" };
export const dynamic = "force-dynamic";

// Work activity (trial). One person at a time: how the time at the computer was spent, in which apps, and what they
// finished. People see only themselves; heads see their team; admins see everyone in the trial.

const text = (day, opts) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", ...opts });
const clock = (iso) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !Number.isNaN(Date.parse(v));

export default async function ActivityPage({ searchParams }) {
  const me = await requireMember();
  const { view, day: asked, person } = await searchParams;
  const [{ people: trial, missing }, members] = await Promise.all([trialPeople(), listMembers({ activeOnly: true })]);
  const inTrial = new Map(trial.map((p) => [p.member_id, p]));
  const people = members
    .filter((m) => inTrial.has(m.id) && canSeeActivityOf(me, m.id))
    .map((m) => ({ id: m.id, name: m.name, groups: m.groups, team: m.groups[0]?.name || "No team", role: inTrial.get(m.id).agreed_at ? (inTrial.get(m.id).last_seen_at ? "Connected" : "Not connected yet") : "Hasn't agreed yet" }))
    .sort((a, b) => a.team.localeCompare(b.team) || a.name.localeCompare(b.name));
  const admin = isAdmin(me);
  if (!people.length && !admin) redirect("/");
  if (!people.length)
    return (
      <div className="page">
        <ActivityTop eyebrow="Trial" title="Work activity" right={<ActivityTabs on="/activity" />} />
        {missing ? (
          <Before053 />
        ) : (
          <div className="card p-10 text-center">
            <p className="text-[22px] font-light tracking-[-0.02em]">Nobody is in the trial yet.</p>
            <p className="mb-5 mt-2 text-sm text-muted">Add two or three people. They agree and connect their own computer.</p>
            <Link href="/activity/people" className="btn-primary">
              Add people
            </Link>
          </div>
        )}
      </div>
    );

  const today = istDay();
  const week = view === "week";
  const day = isDay(asked) && asked <= today ? asked : today;
  // A week runs Monday to Sunday
  const monday = addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
  const [from, to] = week ? [monday, addDays(monday, 6)] : [day, day];
  const picked = people.find((p) => p.id === person) || people.find((p) => p.id === me.id) || people[0];
  const mine = picked.id === me.id;

  const others = people.filter((p) => p.id !== picked.id).map((p) => p.id);
  const [rows, rest, rules, tasks, shifts] = await Promise.all([activityDays([picked.id], from, to, { items: true }), activityDays(others, from, to), activityRules(), finishedTasks(picked.id, from, to), week ? [] : shiftsOf(picked.id, day, day)]);
  const rate = rater(rules, picked.groups);
  const sum = addUp(rows, rate);
  const isSite = (it) => it.kind === "site" || it.name === UNKNOWN_SITE;
  const apps = sum.items.filter((it) => !isSite(it));
  const sites = sum.items.filter(isSite);
  const timeOf = {};
  for (const r of [...rows, ...rest]) timeOf[r.member_id] = (timeOf[r.member_id] || 0) + r.total_s;

  const href = (q) => {
    const params = new URLSearchParams(Object.entries({ view: week ? "week" : "", day: day === today ? "" : day, person: picked.id, ...q }).filter(([, v]) => v));
    return `/activity${params.size ? `?${params}` : ""}`;
  };
  const step = week ? 7 : 1;
  const next = addDays(week ? monday : day, step);
  const starts = rows.map((r) => r.first_at).filter(Boolean).sort();
  const ends = rows.map((r) => r.last_at).filter(Boolean).sort();
  const status = inTrial.get(picked.id);
  const nowAt = new Date().getTime();
  // Only a day that is still being counted gets newer totals
  const running = shifts.find((s) => shiftEnd(s) > nowAt);
  const updated = rows.map((r) => r.updated_at).sort().at(-1);
  const clocked = shifts.map((s) => (shiftEnd(s) > nowAt ? `since ${clock(s.in_at)}` : `${clock(s.in_at)} to ${clock(shiftEnd(s))}${!s.out_at ? " (stopped by itself)" : s.ended_by === "idle" ? " (idle)" : BREAKS[s.ended_by] ? ` (${BREAKS[s.ended_by].toLowerCase()})` : ""}`)).join(", ");

  return (
    <div className="page">
      {running && <ActivityRefresh at={updated || running.in_at} />}
      <ActivityTop
        eyebrow={week ? "Work activity · Week" : `Work activity · ${text(day, { weekday: "long" })}`}
        title={week ? `${text(from, { day: "numeric", month: "short" })} – ${text(to, { day: "numeric", month: "short" })}` : text(day, { day: "numeric", month: "long" })}
        sub="Only time at the computer between clocking in and out. It says nothing about shoots, meetings or how good the work is."
        right={
          <>
            {admin && <ActivityTabs on="/activity" />}
            <nav className="seg">
              <Link href={href({ view: "" })} data-on={!week} className="seg-item">
                Day
              </Link>
              <Link href={href({ view: "week" })} data-on={week} className="seg-item">
                Week
              </Link>
            </nav>
            <Link href={href({ day: addDays(day, -step) })} className="btn-ghost btn-sm">
              <Icon name="back" size={13} /> Previous
            </Link>
            {next <= today && (
              <Link href={href({ day: next === today ? "" : next })} className="btn-ghost btn-sm">
                Next <Icon name="arrow" size={13} />
              </Link>
            )}
          </>
        }
      />

      {mine && !status.last_seen_at && (
        <div className="card mb-5 flex flex-wrap items-center justify-between gap-4 p-5">
          <p className="text-[14px]">You&apos;re in the trial. See what is shared, then connect your computer.</p>
          <Link href="/activity/setup" className="btn-primary">
            Set it up
          </Link>
        </div>
      )}

      <div className={people.length > 1 ? "grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]" : ""}>
        {people.length > 1 && <PeopleList people={people} picked={picked.id} href={href} badge={(p) => <span className="text-[12px] tabular-nums opacity-80">{timeOf[p.id] ? hm(timeOf[p.id]) : "–"}</span>} />}
        <div className="min-w-0 space-y-5">
          <section className="card p-6">
            <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-[15px] font-medium">{picked.name}</h2>
                <p className="mt-2 text-[52px] font-light leading-none tracking-[-0.04em] tabular-nums">{sum.total ? hm(sum.total) : "No data"}</p>
                <p className="mt-2 text-[13px] text-muted">
                  {sum.total ? (week ? "at the computer this week" : `at the computer, ${clock(starts[0])} to ${clock(ends.at(-1))}`) : week || clocked ? "The computer was off, or the tracker hasn't sent anything yet. It doesn't mean no work was done." : "Not clocked in, so nothing was counted. It doesn't mean no work was done."}
                </p>
                {running && <p className="mt-1 text-[13px] text-muted">{updated ? `Updated ${clock(updated)}. New time comes in every 5 minutes.` : "The first time comes in within 5 minutes of clocking in."}</p>}
                {clocked && <p className="mt-1 text-[13px] text-muted">Clocked in: {clocked}</p>}
              </div>
              {mine && running && <BreakPicker />}
            </div>
            {sum.total > 0 && <TimeBar sum={sum} />}
          </section>

          {week && (
            <Block title="Day by day" note="Time at the computer. Open a day to see its apps.">
              <WeekBars
                href={(d) => href({ view: "", day: d === today ? "" : d })}
                days={Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((d) => ({ day: d, name: text(d, { weekday: "short" }), sum: addUp(rows.filter((r) => r.day === d), rate) }))}
              />
            </Block>
          )}

          <div className="grid items-start gap-5 xl:grid-cols-2">
            <Block title="Apps">
              <AppList items={apps} empty="No app was open for a minute or more." />
            </Block>
            <Block title="Websites" note="Only the tab in front counts, not the ones open behind it.">
              <AppList items={sites} empty="No website was open for a minute or more." />
            </Block>
          </div>
          {sum.other >= 60 && <p className="text-[13px] text-muted">Other: {hm(sum.other)}. Apps and websites open for less than a minute in a day.</p>}
          <div>
            <Block title="Tasks sent for review" note="App time alone doesn't show how much got done.">
              {tasks.length ? (
                <ul className="space-y-2.5 text-[13px]">
                  {tasks.map((t) => (
                    <li key={t.id} className="flex gap-2.5">
                      <span className="mt-0.5 shrink-0 text-emerald-400">
                        <Icon name="check" size={14} />
                      </span>
                      <Link href={`/tasks/${t.id}`} className="hover:underline">
                        {t.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-muted">None {week ? "this week" : "on this day"}.</p>
              )}
            </Block>
          </div>
          {mine && status.last_seen_at && (
            <p className="text-[13px] text-muted">
              <Link href="/activity/setup" className="link">
                What is shared, and how to stop
              </Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
