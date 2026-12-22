// Pieces of the daily / monthly work report (src/app/(crm)/reports/page.js). Server components, no state.
import Link from "next/link";
import { forViewer, todayIST } from "@/lib/dailyReport";
import { statusColor } from "@/lib/constants";

/* ------------------------------ helpers ------------------------------ */

const IST = { timeZone: "Asia/Kolkata" };
export const shift = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const istDay = (iso) => new Date(Date.parse(iso) + 330 * 6e4).toISOString().slice(0, 10);
export const time = (iso) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", ...IST });
const date = (iso) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", ...IST });
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const first = (name) => String(name || "").split(" ")[0];
export const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const bigDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "UTC" });
const weekday = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" });
const shortDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
export const monthName = (m) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
export const shiftMonth = (m, n) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7);
};
const STATUS = { assigned: "not started", in_progress: "in progress", revision: "in revision", completed: "with manager", client_rejected: "client asked for changes", on_hold: "on hold" };

// The colours that carry meaning across the page
export const C = { done: "#34d399", late: "#f43f5e", manager: "#a78bfa", hold: "#f59e0b", progress: "#2dd4bf", revision: "#fb923c", todo: "#71717a", lead: "#38bdf8" };
const AVATAR = ["#f4b9c7", "#818cf8", "#fbbf24", "#34d399", "#38bdf8", "#fb923c", "#c084fc", "#f87171"];
const avatarTone = (name) => AVATAR[[...String(name)].reduce((n, ch) => n + ch.charCodeAt(0), 0) % AVATAR.length];
const initials = (name) => String(name).split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

const BAR = [
  ["todo", "not started", C.todo],
  ["in_progress", "in progress", C.progress],
  ["revision", "in revision", C.revision],
  ["with_manager", "with manager", C.manager],
  ["on_hold", "on hold", C.hold],
];

/* ------------------------------ pieces ------------------------------ */

function Avatar({ name, size = 44 }) {
  const tone = avatarTone(name);
  return (
    <span className="grid shrink-0 place-items-center rounded-full font-medium" style={{ width: size, height: size, fontSize: size * 0.36, background: `${tone}26`, color: tone }}>
      {initials(name)}
    </span>
  );
}

/** Big numbers in a row, split by hairlines — the person's day at a glance. */
function Scoreboard({ items }) {
  return (
    <div className="grid grid-cols-2 border-y border-line sm:grid-cols-4">
      {items.map(([label, n, tone], i) => (
        <div key={label} className={`px-1 py-5 sm:px-5 ${i % 2 ? "pl-5" : ""} ${i ? "sm:border-l sm:border-line" : "sm:pl-0"} ${i >= 2 ? "border-t border-line sm:border-t-0" : ""}`}>
          <p className="flex items-center gap-2 text-xs text-muted">
            <span className="h-2 w-2 rounded-full" style={{ background: tone }} />
            {label}
          </p>
          <p className="mt-1 text-[52px] font-light leading-none tracking-[-0.04em] tabular-nums" style={n ? { color: tone } : { opacity: 0.35 }}>
            {n}
          </p>
        </div>
      ))}
    </div>
  );
}

function StackBar({ title, parts }) {
  const total = parts.reduce((n, [, v]) => n + v, 0);
  if (!total) return null;
  return (
    <div>
      <p className="mb-2 text-xs text-muted">{title}</p>
      <div className="flex h-4 gap-1">
        {parts.filter(([, v]) => v).map(([k, v, tone]) => (
          <div key={k} className="rounded-full" style={{ flex: v, background: tone }} title={`${v} ${k}`} />
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
        {parts.filter(([, v]) => v).map(([k, v, tone]) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: tone }} />
            <b className="font-medium text-ink">{v}</b> {k}
          </span>
        ))}
      </div>
    </div>
  );
}

/** A titled block: coloured dot, name, a big count on the right. */
function Section({ title, tone = "var(--color-muted)", count, children, empty }) {
  return (
    <section className="rounded-[20px] border border-line p-5" style={{ background: `linear-gradient(180deg, ${tone}0f, transparent 60%)` }}>
      <header className="mb-2 flex items-baseline gap-2">
        <span className="h-2.5 w-2.5 translate-y-[-1px] rounded-full" style={{ background: tone }} />
        <h3 className="text-[15px] font-medium">{title}</h3>
        {count != null && (
          <span className="ml-auto text-[26px] font-light leading-none tabular-nums" style={{ color: count ? tone : undefined, opacity: count ? 1 : 0.3 }}>
            {count}
          </span>
        )}
      </header>
      {children || <p className="py-1 text-[13px] text-muted">{empty}</p>}
    </section>
  );
}

function Item({ href, title, sub, right, tone }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 border-t border-line py-2.5 text-[13px] first:border-t-0">
      <span className="min-w-0">
        <Link href={href} className="font-medium hover:underline">
          {title}
        </Link>
        {sub && <span className="block text-muted">{sub}</span>}
      </span>
      {right && (
        <span className="whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium" style={{ background: `${tone || "#71717a"}22`, color: tone || "var(--color-muted)" }}>
          {right}
        </span>
      )}
    </li>
  );
}

/** What they did, as a timeline down the side. */
function Timeline({ rows, empty }) {
  if (!rows.length) return <p className="py-1 text-[13px] text-muted">{empty}</p>;
  return (
    <ol className="relative ml-1 border-l border-line">
      {rows.map((r, i) => (
        <li key={i} className="relative pb-3 pl-5 text-[13px] last:pb-0">
          <span className="absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-panel" style={{ background: r.tone || C.progress }} />
          <span className="block text-[11px] text-muted">{r.time}</span>
          {r.href ? (
            <Link href={r.href} className="hover:underline">
              {r.text}
            </Link>
          ) : (
            r.text
          )}
          {r.sub && <span className="block text-muted">{r.sub}</span>}
        </li>
      ))}
    </ol>
  );
}

function Hero({ name, line, tag, said }) {
  return (
    <header className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={name} size={56} />
        <div className="min-w-0">
          <h2 className="text-[34px] font-light leading-none tracking-[-0.03em] md:text-[40px]">{name}</h2>
          <p className="mt-1.5 text-[13px] text-muted">{line}</p>
        </div>
        {tag && <span className="ml-auto rounded-full border border-line px-3 py-1 text-[11px] text-muted">{tag}</span>}
      </div>
      <p className="max-w-3xl text-[19px] leading-snug tracking-[-0.01em] md:text-[22px]">{said}</p>
    </header>
  );
}

const Said = ({ parts }) =>
  parts.filter(Boolean).map(([text, tone], i) => (
    <span key={i} style={tone ? { color: tone } : undefined}>
      {text}{" "}
    </span>
  ));

/* ------------------------------ a person's day ------------------------------ */

export function PersonCard({ p, report, day }) {
  const c = p.counts;
  const t = p.tasks;
  const today = istDay(report.at);
  const isToday = day === todayIST();
  const lateIds = new Set(t.late.map((x) => x.id));
  const open = [...t.revision, ...t.in_progress, ...t.todo].filter((x) => !lateIds.has(x.id));
  const due = (x) => (x.due_at ? istDay(x.due_at) : "");
  const upcoming = [
    ["Due today", open.filter((x) => due(x) === today)],
    ["Tomorrow", open.filter((x) => due(x) === shift(today, 1))],
    ["Later", open.filter((x) => due(x) > shift(today, 1)).sort((a, b) => due(a).localeCompare(due(b)))],
    ["No due date", open.filter((x) => !due(x))],
  ].filter(([, l]) => l.length);
  const checkers = [...new Set(t.with_manager.map((x) => x.by).filter(Boolean))];
  const cbo = ["CGO", "CBO", "COO", "Co-founder"].includes(p.role);
  const who = cbo ? [] : [p.checkers?.lead && `team lead ${p.checkers.lead}`, p.checkers?.head && `manager ${p.checkers.head}`, p.checkers?.cbo && p.checkers.cbo !== p.checkers.head && `${p.checkers.cboTitle || "CBO"} ${p.checkers.cbo}`].filter(Boolean);
  const since = (iso) => (istDay(iso) === today ? time(iso) : date(iso));
  const when = isToday ? "today" : "that day";

  const said = [
    [c.submitted ? `Sent ${plural(c.submitted, "task")} for review ${when}.` : `Nothing sent for review ${when}.`],
    c.approved && [`${plural(c.approved, "task")} approved.`, C.done],
    c.late && [`${c.late === 1 ? "1 task is" : `${c.late} tasks are`} late.`, C.late],
    c.with_manager && [`${c.with_manager} waiting for ${checkers.length ? checkers.map(first).join(" / ") : "the manager"} to check.`],
    c.to_review && [`${plural(c.to_review, "task")} from the team waiting for ${first(p.name)}.`, C.manager],
    c.on_hold && [`${c.on_hold} on hold.`, C.hold],
  ];

  return (
    <article className="card flex flex-col gap-7 p-6 md:p-8">
      <Hero name={p.name} line={[cbo ? p.role : p.role === "Member" ? p.team : `${p.role} · ${p.team}`, ...who].join(" · ")} said={<Said parts={said} />} />
      <Scoreboard
        items={[
          [`Done ${when}`, c.submitted, C.done],
          ["Late", c.late, C.late],
          ["With manager", c.with_manager, C.manager],
          ["On hold", c.on_hold, C.hold],
        ]}
      />
      <StackBar title="Everything open right now" parts={BAR.map(([k, l, tone]) => [l, c[k] || 0, tone])} />

      {t.to_review.length > 0 && (
        <Section title={`Waiting for ${first(p.name)} to check`} tone={C.manager} count={t.to_review.length}>
          <ul>
            {t.to_review.map((x) => (
              <Item key={x.id} href={`/tasks/${x.id}`} title={x.title} sub={[x.brand, `by ${x.who}`].filter(Boolean).join(" · ")} right={x.completed_at && `since ${since(x.completed_at)}`} tone={C.manager} />
            ))}
          </ul>
        </Section>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="flex flex-col gap-4">
          <Section title="Late" tone={C.late} count={t.late.length} empty="Nothing late. Nice.">
            {t.late.length > 0 && (
              <ul>
                {[...t.late]
                  .sort((a, b) => a.due_at.localeCompare(b.due_at))
                  .map((x) => {
                    const n = Math.max(1, daysBetween(istDay(x.due_at), today));
                    return <Item key={x.id} href={`/tasks/${x.id}`} title={x.title} sub={[x.brand, STATUS[x.status], `was due ${date(x.due_at)}`].filter(Boolean).join(" · ")} right={`${plural(n, "day")} late`} tone={C.late} />;
                  })}
              </ul>
            )}
          </Section>
          <Section title="Waiting on someone else" tone={C.hold} count={t.with_manager.length + t.on_hold.length} empty="Nothing stuck.">
            {t.with_manager.length + t.on_hold.length > 0 && (
              <ul>
                {t.with_manager.map((x) => (
                  <Item key={x.id} href={`/tasks/${x.id}`} title={x.title} sub={[x.brand, x.by ? `${first(x.by)} to check` : "manager to check"].filter(Boolean).join(" · ")} right={x.completed_at && `sent ${since(x.completed_at)}`} tone={C.manager} />
                ))}
                {t.on_hold.map((x) => (
                  <Item key={x.id} href={`/tasks/${x.id}`} title={x.title} sub={`On hold · ${x.hold_reason ? `“${x.hold_reason}”` : "no reason given"}`} right={x.held_at && `since ${date(x.held_at)}`} tone={C.hold} />
                ))}
              </ul>
            )}
          </Section>
        </div>
        <div className="flex flex-col gap-4">
          <Section title={`What ${first(p.name)} did ${when}`} tone={C.progress} count={(p.activity || []).length}>
            <Timeline rows={(p.activity || []).map((a) => ({ time: time(a.at), text: a.text, href: `/tasks/${a.task_id}` }))} empty="No task updates in the CRM." />
          </Section>
          {upcoming.length > 0 && (
            <Section title="Coming up" tone={C.todo} count={open.length}>
              {upcoming.map(([label, list]) => (
                <div key={label} className="mt-1">
                  <p className="pt-2 text-[11px] uppercase tracking-[0.12em] text-muted">
                    {label} · {list.length}
                  </p>
                  <ul>
                    {list.map((x) => (
                      <Item key={x.id} href={`/tasks/${x.id}`} title={x.title} sub={[x.brand, STATUS[x.status]].filter(Boolean).join(" · ")} right={label === "Later" && x.due_at ? date(x.due_at) : null} />
                    ))}
                  </ul>
                </div>
              ))}
            </Section>
          )}
        </div>
      </div>
    </article>
  );
}

/* ------------------------------ a sales person's day ------------------------------ */

export function SalesCard({ p, day }) {
  const s = p.sales;
  const when = day === todayIST() ? "today" : "that day";
  const said = [
    [s.assigned.length ? `${plural(s.assigned.length, "new lead")} came in ${when}.` : `No new leads ${when}.`],
    [`Worked on ${plural(s.worked.length, "lead")}.`, s.worked.length ? C.done : null],
    [s.booked.length ? `${plural(s.booked.length, "meeting")} booked.` : "No meetings booked.", s.booked.length ? C.manager : null],
    s.follow_missed.length && [`${plural(s.follow_missed.length, "follow-up")} missed.`, C.late],
    s.won && [`${s.won} won!`, C.done],
  ];
  const sub = (l) => [l.status, l.note].filter(Boolean).join(" · ");

  return (
    <article className="card flex flex-col gap-7 p-6 md:p-8">
      <Hero name={p.name} line={[p.role === "Member" ? "Sales" : `${p.role} · Sales`, p.checkers?.head && `manager ${p.checkers.head}`].filter(Boolean).join(" · ")} tag="Sales" said={<Said parts={said} />} />
      <Scoreboard
        items={[
          [`New leads ${when}`, s.assigned.length, C.lead],
          ["Leads worked on", s.worked.length, C.done],
          ["Meetings booked", s.booked.length, C.manager],
          ["Follow-ups missed", s.follow_missed.length, C.late],
        ]}
      />
      <StackBar title={`All ${s.open} open leads, by stage`} parts={s.stages.map(([name, n]) => [name, n, statusColor(name)])} />

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="flex flex-col gap-4">
          <Section title={`What ${first(p.name)} did ${when}`} tone={C.done} count={s.worked.length}>
            <Timeline
              rows={s.worked.flatMap((l) => l.actions.map((a) => ({ time: time(a.at), text: l.label, sub: a.what, href: `/leads/${l.id}`, tone: C.done })))}
              empty="No lead updates in the CRM."
            />
            {s.uploaded > 0 && <p className="mt-2 text-[13px] text-muted">Also uploaded {plural(s.uploaded, "lead")} from a sheet.</p>}
          </Section>
          <Section title="Meetings and follow-ups" tone={C.manager} count={s.booked.length + s.happening.length + s.follow_due.length} empty={`Nothing booked or due ${when}.`}>
            {s.booked.length + s.happening.length + s.follow_due.length > 0 && (
              <ul>
                {s.booked.map((m) => (
                  <Item key={`b${m.id}`} href={`/leads/${m.lead_id}`} title={m.label} sub={`${m.kind === "proposal" ? "Proposal" : "Discovery"} meeting · ${date(m.starts_at)}, ${time(m.starts_at)}`} right="booked" tone={C.manager} />
                ))}
                {s.happening
                  .filter((m) => !s.booked.some((b) => b.id === m.id))
                  .map((m) => (
                    <Item key={`h${m.id}`} href={`/leads/${m.lead_id}`} title={m.label} sub={`${m.kind === "proposal" ? "Proposal" : "Discovery"} meeting ${when}`} right={time(m.starts_at)} tone={C.manager} />
                  ))}
                {s.follow_due.map((l) => (
                  <Item key={`f${l.id}`} href={`/leads/${l.id}`} title={l.label} sub={sub(l)} right={`follow-up ${time(l.at)}`} tone={C.hold} />
                ))}
              </ul>
            )}
          </Section>
        </div>
        <div className="flex flex-col gap-4">
          <Section title="Follow-ups missed" tone={C.late} count={s.follow_missed.length} empty="None missed.">
            {s.follow_missed.length > 0 && (
              <ul>
                {s.follow_missed.map((l) => (
                  <Item key={l.id} href={`/leads/${l.id}`} title={l.label} sub={sub(l)} right={`was due ${date(l.at)}`} tone={C.late} />
                ))}
              </ul>
            )}
          </Section>
          {s.assigned.length > 0 && (
            <Section title={`New leads ${when}`} tone={C.lead} count={s.assigned.length}>
              <ul>
                {s.assigned.map((l) => (
                  <Item key={l.id} href={`/leads/${l.id}`} title={l.label} sub={l.status} />
                ))}
              </ul>
            </Section>
          )}
          {s.quiet.length > 0 && (
            <Section title="No update in 3+ days" tone={C.todo} count={s.quiet.length}>
              <ul>
                {s.quiet.map((l) => (
                  <Item key={l.id} href={`/leads/${l.id}`} title={l.label} sub={l.status} right={`last ${date(l.since)}`} />
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </article>
  );
}

/* ------------------------------ people list ------------------------------ */

export function PeopleList({ people, picked, href, badge }) {
  const teams = [...new Set(people.map((p) => p.team))];
  return (
    <nav className="card h-fit p-2 lg:sticky lg:top-4 lg:max-h-[calc(100svh-2rem)] lg:overflow-y-auto">
      {teams.map((team) => (
        <div key={team} className="mb-1">
          <p className="px-3 pb-1 pt-3 text-[11px] uppercase tracking-[0.12em] text-muted">{team}</p>
          {people
            .filter((p) => p.team === team)
            .map((p) => {
              const on = picked === p.id;
              return (
                <Link
                  key={p.id}
                  href={href({ person: p.id })}
                  className={`flex items-center gap-2.5 rounded-2xl px-2.5 py-2 text-[13px] transition ${on ? "text-on-solid" : "hover:bg-panel-2"}`}
                  style={on ? { background: "var(--solid-grad)", boxShadow: "var(--solid-shadow)" } : undefined}
                >
                  <Avatar name={p.name} size={30} />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{p.name}</span>
                    <span className={`block truncate text-[11px] ${on ? "opacity-75" : "text-muted"}`}>{p.sales ? "Sales" : p.role}</span>
                  </span>
                  {badge(p, on)}
                </Link>
              );
            })}
        </div>
      ))}
    </nav>
  );
}

export const Num = ({ n, tone, on }) =>
  n ? (
    <span className="min-w-6 rounded-full px-1.5 py-0.5 text-center text-[11px] font-medium tabular-nums" style={on ? { background: "rgb(255 255 255 / 0.2)" } : { background: `${tone}22`, color: tone }}>
      {n}
    </span>
  ) : null;

export const dayBadge = (p, on) => (
  <span className="flex gap-1">
    <Num n={p.sales ? p.sales.worked.length : p.counts.submitted} tone={C.done} on={on} />
    <Num n={p.sales ? p.sales.follow_missed.length : p.counts.late} tone={C.late} on={on} />
  </span>
);

/* ------------------------------ month ------------------------------ */

export function monthTotals(days, me) {
  const people = new Map();
  for (const { day, data } of days) {
    for (const p of forViewer(data, me).people) {
      if (!people.has(p.id)) people.set(p.id, { id: p.id, days: [] });
      const x = people.get(p.id);
      Object.assign(x, { name: p.name, role: p.role, team: p.team, sales: x.sales || !!p.sales });
      x.days.push({
        day,
        rebuilt: !!data.rebuilt,
        submitted: p.counts.submitted || 0,
        approved: p.counts.approved || 0,
        late: p.counts.late || 0,
        on_hold: p.counts.on_hold || 0,
        activity: (p.activity || []).length,
        assigned: p.sales?.assigned.length || 0,
        worked: p.sales?.worked.length || 0,
        booked: p.sales?.booked.length || 0,
        missed: p.sales?.follow_missed.length || 0,
      });
    }
  }
  const total = (x, k) => x.days.reduce((n, d) => n + d[k], 0);
  return [...people.values()]
    .map((x) => ({
      ...x,
      t: Object.fromEntries(["submitted", "approved", "late", "on_hold", "activity", "assigned", "worked", "booked", "missed"].map((k) => [k, total(x, k)])),
      quietDays: x.days.filter((d) => (x.sales ? !d.worked : !d.activity && !d.submitted)).length,
    }))
    .sort((a, b) => a.team.localeCompare(b.team) || a.name.localeCompare(b.name));
}

export function MonthCard({ x, month, dayHref }) {
  const n = x.days.length;
  const avgLate = n ? Math.round((x.t.late / n) * 10) / 10 : 0;
  const cols = x.sales
    ? [["assigned", "New leads", C.lead], ["worked", "Worked on", C.done], ["booked", "Meetings", C.manager], ["missed", "Missed follow-ups", C.late]]
    : [["submitted", "Sent for review", C.done], ["approved", "Approved", C.done], ["late", "Late at day end", C.late], ["on_hold", "On hold", C.hold], ["activity", "Updates", C.progress]];
  const peak = Math.max(1, ...x.days.map((d) => (x.sales ? d.worked : d.submitted + d.activity)));
  return (
    <article className="card flex flex-col gap-7 p-6 md:p-8">
      <Hero
        name={x.name}
        line={`${x.sales ? "Sales" : `${x.role} · ${x.team}`} · ${monthName(month)} · ${plural(n, "day")}${x.days.some((d) => d.rebuilt) ? ", some rebuilt from lead history" : " saved"}`}
        said={
          <Said
            parts={
              x.sales
                ? [[`${plural(x.t.assigned, "new lead")}, worked on ${plural(x.t.worked, "lead")}, booked ${plural(x.t.booked, "meeting")}.`], x.quietDays && [`${plural(x.quietDays, "day")} with no lead updates.`, C.late]]
                : [[`Sent ${plural(x.t.submitted, "task")} for review, ${x.t.approved} approved.`], x.quietDays && [`${plural(x.quietDays, "day")} with no updates in the CRM.`, C.late]]
            }
          />
        }
      />
      <Scoreboard
        items={
          x.sales
            ? [["New leads", x.t.assigned, C.lead], ["Leads worked on", x.t.worked, C.done], ["Meetings booked", x.t.booked, C.manager], ["Quiet days", x.quietDays, C.late]]
            : [["Sent for review", x.t.submitted, C.done], ["Approved", x.t.approved, C.done], ["Late, a day on average", avgLate, C.late], ["Quiet days", x.quietDays, C.hold]]
        }
      />
      {/* one bar per day: how much got done */}
      <div>
        <p className="mb-2 text-xs text-muted">{x.sales ? "Leads worked on, day by day" : "Work done, day by day"}</p>
        <div className="flex h-24 items-end gap-1">
          {x.days.map((d) => {
            const v = x.sales ? d.worked : d.submitted + d.activity;
            return (
              <Link key={d.day} href={dayHref(d.day)} title={`${shortDay(d.day)}: ${v}`} className="flex-1 rounded-t-md transition hover:opacity-80" style={{ height: `${Math.max(4, (v / peak) * 100)}%`, background: v ? C.done : "var(--color-line-strong)" }} />
            );
          })}
        </div>
      </div>
      <Section title="Day by day" tone={C.todo}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="text-[11px] text-muted">
              <tr>
                <th className="py-2 font-medium">Day</th>
                {cols.map(([k, l]) => (
                  <th key={k} className="px-2 py-2 text-center font-medium">
                    {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...x.days].reverse().map((d) => (
                <tr key={d.day} className="border-t border-line">
                  <td className="py-2">
                    {d.rebuilt ? (
                      <span title="Rebuilt from lead history: no saved report for this day">
                        {shortDay(d.day)} <span className="text-[11px] text-muted">· from history</span>
                      </span>
                    ) : (
                      <Link href={dayHref(d.day)} className="hover:underline">
                        {shortDay(d.day)}
                      </Link>
                    )}
                  </td>
                  {cols.map(([k, , tone]) => (
                    <td key={k} className="px-2 py-2 text-center tabular-nums" style={d[k] ? (k === "late" || k === "missed" ? { color: tone } : undefined) : { opacity: 0.3 }}>
                      {d[k]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </article>
  );
}

