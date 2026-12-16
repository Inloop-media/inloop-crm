import Link from "next/link";
import Icon from "@/components/Icon";
import { PageTop } from "@/components/Desk";
import { requireMember } from "@/lib/auth";
import { canSeeReports } from "@/lib/permissions";
import { forViewer, getMonth, getReport, isDay, todayIST } from "@/lib/dailyReport";
import { statusColor } from "@/lib/constants";

export const metadata = { title: "Daily report" };
export const dynamic = "force-dynamic";

// Daily work report: one card per person. Top: a one-line summary and four numbers; then every open task as
// one coloured bar; then what's late, what they did today, what's waiting on someone else, and what's coming up.

const IST = { timeZone: "Asia/Kolkata" };
const shift = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const istDay = (iso) => new Date(Date.parse(iso) + 330 * 6e4).toISOString().slice(0, 10);
const nice = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const time = (iso) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", ...IST });
const date = (iso) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", ...IST });
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const first = (name) => String(name || "").split(" ")[0];
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const STATUS = { assigned: "not started", in_progress: "in progress", revision: "in revision", completed: "with manager", client_rejected: "client asked for changes", on_hold: "on hold" };

const BAR = [
  ["todo", "not started", "bg-zinc-500"],
  ["in_progress", "in progress", "bg-teal-400"],
  ["revision", "in revision", "bg-orange-400"],
  ["with_manager", "with manager", "bg-violet-400"],
  ["on_hold", "on hold", "bg-amber-400"],
];

function Row({ t, children, right }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-t border-line py-2 text-[13px] first:border-t-0">
      <span className="min-w-0">
        <Link href={`/tasks/${t.id}`} className="font-medium hover:underline">{t.title}</Link>
        {t.brand && <span className="text-muted"> · {t.brand}</span>}
        {children}
      </span>
      {right}
    </li>
  );
}

const Tag = ({ className = "", children }) => <span className={`h-fit whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] ${className}`}>{children}</span>;

function Box({ icon, title, tone = "bg-panel-2", titleClass = "", children }) {
  return (
    <section className={`mt-3 rounded-xl px-4 py-3 ${tone}`}>
      <h3 className={`mb-1 flex items-center gap-2 text-[14px] font-medium ${titleClass}`}>
        <Icon name={icon} size={14} /> {title}
      </h3>
      {children}
    </section>
  );
}

function PersonCard({ p, report, day }) {
  const c = p.counts;
  const t = p.tasks;
  const today = istDay(report.at);
  const isToday = day === todayIST();
  const lateIds = new Set(t.late.map((x) => x.id));
  const open = [...t.revision, ...t.in_progress, ...t.todo].filter((x) => !lateIds.has(x.id));
  const due = (x) => (x.due_at ? istDay(x.due_at) : "");
  const upcoming = [
    ["Due today", open.filter((x) => due(x) === today)],
    ["Due tomorrow", open.filter((x) => due(x) === shift(today, 1))],
    ["Later", open.filter((x) => due(x) > shift(today, 1)).sort((a, b) => due(a).localeCompare(due(b)))],
    ["No due date", open.filter((x) => !due(x))],
  ].filter(([, l]) => l.length);
  const checkers = [...new Set(t.with_manager.map((x) => x.by).filter(Boolean))];
  const totalOpen = BAR.reduce((n, [k]) => n + c[k], 0);
  const who = [p.checkers?.lead && `team lead ${p.checkers.lead}`, p.checkers?.head && `manager ${p.checkers.head}`, p.checkers?.cbo && p.checkers.cbo !== p.checkers.head && `CBO ${p.checkers.cbo}`].filter(Boolean);
  const since = (iso) => (istDay(iso) === today ? time(iso) : date(iso));

  // The one-line summary
  const said = [];
  said.push(<span key="s">{c.submitted ? `Sent ${plural(c.submitted, "task")} for review${isToday ? " today" : ""}.` : `Nothing sent for review${isToday ? " today" : ""}.`}</span>);
  if (c.approved) said.push(<span key="a" className="text-emerald-400">{plural(c.approved, "task")} approved.</span>);
  if (c.late) said.push(<span key="l" className="text-rose-400">{c.late === 1 ? "1 task is" : `${c.late} tasks are`} late.</span>);
  if (c.with_manager) said.push(<span key="m">{c.with_manager === 1 ? "1 task is" : `${c.with_manager} tasks are`} waiting for {checkers.length ? checkers.map(first).join(" / ") : "the manager"} to check.</span>);
  if (c.to_review) said.push(<span key="r">{plural(c.to_review, "task")} from the team waiting for {first(p.name)} to check.</span>);
  if (c.on_hold) said.push(<span key="h">{c.on_hold} on hold.</span>);

  return (
    <article id={p.id} className="card p-5">
      <header className="flex flex-wrap items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-violet-400/15 text-sm font-medium text-violet-300">
          {p.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="text-[16px] font-medium">{p.name}</p>
          <p className="text-xs text-muted">{[p.role === "Member" ? p.team : `${p.role} · ${p.team}`, ...who].join(" · ")}</p>
        </div>
      </header>

      <p className="mt-4 flex flex-wrap gap-x-1.5 rounded-lg bg-panel-2 px-3 py-2.5 text-sm">{said}</p>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Done today", c.submitted, "bg-emerald-400/10 text-emerald-400"],
          ["Late", c.late, "bg-rose-400/10 text-rose-400"],
          ["With manager", c.with_manager, "bg-violet-400/10 text-violet-300"],
          ["On hold", c.on_hold, "bg-amber-400/10 text-amber-400"],
        ].map(([l, n, cls]) => (
          <div key={l} className={`rounded-xl px-3.5 py-3 ${cls}`}>
            <p className="text-xs">{l}</p>
            <p className="text-[28px] font-medium leading-tight tabular-nums">{n}</p>
          </div>
        ))}
      </div>

      {totalOpen > 0 && (
        <div className="mt-4">
          <p className="mb-1.5 text-xs text-muted">All {totalOpen} open tasks right now</p>
          <div className="flex h-3.5 gap-0.5 overflow-hidden rounded">
            {BAR.filter(([k]) => c[k]).map(([k, , cls]) => <div key={k} className={cls} style={{ flex: c[k] }} />)}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {BAR.filter(([k]) => c[k]).map(([k, l, cls]) => (
              <span key={k} className="flex items-center gap-1.5">
                <span className={`h-2.5 w-2.5 rounded-sm ${cls}`} />
                {c[k]} {l}
              </span>
            ))}
          </div>
        </div>
      )}

      {t.to_review.length > 0 && (
        <Box icon="check" title={`Team's work waiting for ${first(p.name)} to check`} tone="bg-violet-400/10" titleClass="text-violet-300">
          <ul>
            {t.to_review.map((x) => (
              <Row key={x.id} t={x} right={x.completed_at && <Tag className="bg-violet-400/15 text-violet-300">since {since(x.completed_at)}</Tag>}>
                <span className="text-muted"> · by {x.who}</span>
              </Row>
            ))}
          </ul>
        </Box>
      )}

      {t.late.length > 0 && (
        <Box icon="alert" title="Late, needs attention" tone="bg-rose-400/10" titleClass="text-rose-400">
          <ul>
            {[...t.late]
              .sort((a, b) => a.due_at.localeCompare(b.due_at))
              .map((x) => {
                const n = Math.max(1, daysBetween(istDay(x.due_at), today));
                return (
                  <Row key={x.id} t={x} right={<Tag className="bg-rose-400/15 text-rose-300">{plural(n, "day")} late</Tag>}>
                    <span className="text-rose-300/80">
                      {" "}
                      · {STATUS[x.status]} · was due {date(x.due_at)}
                    </span>
                  </Row>
                );
              })}
          </ul>
        </Box>
      )}

      <Box icon="clock" title={`What ${first(p.name)} did ${isToday ? "today" : "that day"}`}>
        {p.activity?.length ? (
          <ul>
            {p.activity.map((a, i) => (
              <li key={i} className="flex gap-3 border-t border-line py-2 text-[13px] first:border-t-0">
                <span className="w-16 shrink-0 text-muted">{time(a.at)}</span>
                <Link href={`/tasks/${a.task_id}`} className="hover:underline">
                  {a.text}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-1 text-[13px] text-muted">No task updates in the CRM.</p>
        )}
      </Box>

      {(t.with_manager.length > 0 || t.on_hold.length > 0) && (
        <Box icon="refresh" title="Waiting on someone else">
          <ul>
            {t.with_manager.map((x) => (
              <Row key={x.id} t={x} right={x.completed_at && <Tag className="bg-violet-400/15 text-violet-300">since {since(x.completed_at)}</Tag>}>
                <span className="text-muted"> · {x.by ? `${first(x.by)} to check` : "manager to check"}</span>
              </Row>
            ))}
            {t.on_hold.map((x) => (
              <Row key={x.id} t={x} right={x.held_at && <Tag className="bg-amber-400/15 text-amber-300">on hold since {date(x.held_at)}</Tag>}>
                <span className="block text-muted">Reason: {x.hold_reason ? `“${x.hold_reason}”` : "none given"}</span>
              </Row>
            ))}
          </ul>
        </Box>
      )}

      {upcoming.length > 0 && (
        <Box icon="calendar" title="Coming up">
          {upcoming.map(([label, list]) => (
            <div key={label}>
              <p className="mt-2 text-[11px] text-muted">
                {label} · {list.length}
              </p>
              <ul>
                {list.map((x) => (
                  <Row key={x.id} t={x} right={label === "Later" && x.due_at ? <span className="text-xs text-muted">{date(x.due_at)}</span> : null}>
                    <span className="text-muted"> · {STATUS[x.status]}</span>
                  </Row>
                ))}
              </ul>
            </div>
          ))}
        </Box>
      )}
    </article>
  );
}

const Avatar = ({ name }) => (
  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-violet-400/15 text-sm font-medium text-violet-300">
    {name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}
  </span>
);

function LeadRow({ l, right, children }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-t border-line py-2 text-[13px] first:border-t-0">
      <span className="min-w-0">
        <Link href={`/leads/${l.id || l.lead_id}`} className="font-medium hover:underline">{l.label}</Link>
        {l.status && <span className="text-muted"> · {l.status}</span>}
        {children}
      </span>
      {right}
    </li>
  );
}

/** A sales person's card: leads, not tasks. */
function SalesCard({ p, day }) {
  const s = p.sales;
  const isToday = day === todayIST();
  const dayWord = isToday ? "today" : "that day";
  const said = [
    <span key="a">{s.assigned.length ? `${plural(s.assigned.length, "new lead")} assigned ${dayWord}.` : `No new leads ${dayWord}.`}</span>,
    <span key="w">Worked on {plural(s.worked.length, "lead")}.</span>,
    <span key="m">{s.booked.length ? `${plural(s.booked.length, "meeting")} booked.` : "No meetings booked."}</span>,
  ];
  if (s.follow_missed.length) said.push(<span key="f" className="text-rose-400">{plural(s.follow_missed.length, "follow-up")} missed.</span>);
  if (s.won) said.push(<span key="won" className="text-emerald-400">{s.won} won!</span>);

  return (
    <article id={p.id} className="card p-5">
      <header className="flex flex-wrap items-center gap-3">
        <Avatar name={p.name} />
        <div className="min-w-0">
          <p className="text-[16px] font-medium">{p.name}</p>
          <p className="text-xs text-muted">{[`${p.role === "Member" ? "Sales" : `${p.role} · Sales`}`, p.checkers?.head && `manager ${p.checkers.head}`].filter(Boolean).join(" · ")}</p>
        </div>
        <span className="ml-auto rounded-full bg-sky-400/10 px-2.5 py-1 text-[11px] text-sky-300">Sales report</span>
      </header>

      <p className="mt-4 flex flex-wrap gap-x-1.5 rounded-lg bg-panel-2 px-3 py-2.5 text-sm">{said}</p>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["New leads " + dayWord, s.assigned.length, "bg-sky-400/10 text-sky-300"],
          ["Leads worked on", s.worked.length, "bg-emerald-400/10 text-emerald-400"],
          ["Meetings booked", s.booked.length, "bg-violet-400/10 text-violet-300"],
          ["Follow-ups missed", s.follow_missed.length, "bg-rose-400/10 text-rose-400"],
        ].map(([l, n, cls]) => (
          <div key={l} className={`rounded-xl px-3.5 py-3 ${cls}`}>
            <p className="text-xs">{l}</p>
            <p className="text-[28px] font-medium leading-tight tabular-nums">{n}</p>
          </div>
        ))}
      </div>

      {s.open > 0 && (
        <div className="mt-4">
          <p className="mb-1.5 text-xs text-muted">All {s.open} open leads, by stage</p>
          <div className="flex h-3.5 gap-0.5 overflow-hidden rounded">
            {s.stages.map(([name, n]) => <div key={name} style={{ flex: n, background: statusColor(name) }} />)}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {s.stages.map(([name, n]) => (
              <span key={name} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: statusColor(name) }} />
                {n} {name}
              </span>
            ))}
          </div>
        </div>
      )}

      {s.follow_missed.length > 0 && (
        <Box icon="alert" title="Follow-ups missed" tone="bg-rose-400/10" titleClass="text-rose-400">
          <ul>
            {s.follow_missed.map((l) => (
              <LeadRow key={l.id} l={l} right={<Tag className="bg-rose-400/15 text-rose-300">was due {date(l.at)}</Tag>}>
                {l.note && <span className="block text-muted">{l.note}</span>}
              </LeadRow>
            ))}
          </ul>
        </Box>
      )}

      <Box icon="clock" title={`What ${first(p.name)} did ${dayWord}`}>
        {s.worked.length ? (
          <ul>
            {s.worked.map((l) => (
              <LeadRow key={l.id} l={{ ...l, status: "" }}>
                {l.actions.map((a, i) => (
                  <span key={i} className="block text-muted">
                    {time(a.at)} · {a.what}
                  </span>
                ))}
              </LeadRow>
            ))}
          </ul>
        ) : (
          <p className="py-1 text-[13px] text-muted">No lead updates in the CRM.</p>
        )}
        {s.uploaded > 0 && <p className="mt-1 text-[13px] text-muted">Also uploaded {plural(s.uploaded, "lead")} from a sheet.</p>}
      </Box>

      {(s.booked.length > 0 || s.happening.length > 0 || s.follow_due.length > 0) && (
        <Box icon="calendar" title="Meetings and follow-ups">
          <ul>
            {s.booked.map((m) => (
              <LeadRow key={`b${m.id}`} l={{ id: m.lead_id, label: m.label }} right={<Tag className="bg-violet-400/15 text-violet-300">booked</Tag>}>
                <span className="text-muted"> · {m.kind === "proposal" ? "Proposal" : "Discovery"} meeting on {date(m.starts_at)}, {time(m.starts_at)}</span>
              </LeadRow>
            ))}
            {s.happening.filter((m) => !s.booked.some((b) => b.id === m.id)).map((m) => (
              <LeadRow key={`h${m.id}`} l={{ id: m.lead_id, label: m.label }} right={<Tag className="bg-panel text-muted">{time(m.starts_at)}</Tag>}>
                <span className="text-muted"> · {m.kind === "proposal" ? "Proposal" : "Discovery"} meeting {dayWord}</span>
              </LeadRow>
            ))}
            {s.follow_due.map((l) => (
              <LeadRow key={`f${l.id}`} l={l} right={<Tag className="bg-amber-400/15 text-amber-300">follow-up {time(l.at)}</Tag>}>
                {l.note && <span className="block text-muted">{l.note}</span>}
              </LeadRow>
            ))}
          </ul>
        </Box>
      )}

      {s.assigned.length > 0 && (
        <Box icon="leads" title={`New leads ${dayWord}`} tone="bg-sky-400/10" titleClass="text-sky-300">
          <ul>
            {s.assigned.map((l) => <LeadRow key={l.id} l={l} />)}
          </ul>
        </Box>
      )}

      {s.quiet.length > 0 && (
        <Box icon="refresh" title="No update in 3+ days">
          <ul>
            {s.quiet.map((l) => (
              <LeadRow key={l.id} l={l} right={<span className="text-xs text-muted">last update {date(l.since)}</span>} />
            ))}
          </ul>
        </Box>
      )}
    </article>
  );
}

const monthName = (m) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const shiftMonth = (m, n) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
const shortDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** The people list on the left: one row each, the person you're looking at highlighted. */
function PeopleList({ people, picked, href, badge }) {
  const teams = [...new Set(people.map((p) => p.team))];
  return (
    <nav className="card h-fit p-2 lg:sticky lg:top-4">
      {teams.map((team) => (
        <div key={team} className="mb-1">
          <p className="px-3 pb-1 pt-2 text-[11px] text-muted">{team}</p>
          {people
            .filter((p) => p.team === team)
            .map((p) => (
              <Link key={p.id} href={href({ person: p.id })} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] ${picked === p.id ? "bg-panel-2 text-ink" : "text-muted hover:bg-panel-2 hover:text-ink"}`}>
                <span className="min-w-0 flex-1 truncate">
                  {p.name}
                  <span className="block truncate text-[11px] text-muted">{p.sales ? "Sales" : p.role}</span>
                </span>
                {badge(p)}
              </Link>
            ))}
        </div>
      ))}
    </nav>
  );
}

const Num = ({ n, cls }) => (n ? <span className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${cls}`}>{n}</span> : null);

function dayBadge(p) {
  if (p.sales)
    return (
      <span className="flex gap-1">
        <Num n={p.sales.worked.length} cls="bg-emerald-400/10 text-emerald-400" />
        <Num n={p.sales.follow_missed.length} cls="bg-rose-400/10 text-rose-400" />
      </span>
    );
  return (
    <span className="flex gap-1">
      <Num n={p.counts.submitted} cls="bg-emerald-400/10 text-emerald-400" />
      <Num n={p.counts.late} cls="bg-rose-400/10 text-rose-400" />
    </span>
  );
}

/** Month: add up every saved day, person by person. */
function monthTotals(days, me) {
  const people = new Map();
  for (const { day, data } of days) {
    for (const p of forViewer(data, me).people) {
      if (!people.has(p.id)) people.set(p.id, { id: p.id, name: p.name, role: p.role, team: p.team, sales: !!p.sales, days: [] });
      const x = people.get(p.id);
      Object.assign(x, { name: p.name, role: p.role, team: p.team, sales: x.sales || !!p.sales });
      x.days.push({
        day,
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

function MonthCard({ x, month, dayHref }) {
  const n = x.days.length;
  const avgLate = n ? Math.round((x.t.late / n) * 10) / 10 : 0;
  const tiles = x.sales
    ? [
        ["New leads", x.t.assigned, "bg-sky-400/10 text-sky-300"],
        ["Leads worked on", x.t.worked, "bg-emerald-400/10 text-emerald-400"],
        ["Meetings booked", x.t.booked, "bg-violet-400/10 text-violet-300"],
        ["Days with no lead updates", x.quietDays, "bg-rose-400/10 text-rose-400"],
      ]
    : [
        ["Sent for review", x.t.submitted, "bg-emerald-400/10 text-emerald-400"],
        ["Approved", x.t.approved, "bg-emerald-400/10 text-emerald-400"],
        ["Late tasks, average a day", avgLate, "bg-rose-400/10 text-rose-400"],
        ["Days with no task updates", x.quietDays, "bg-amber-400/10 text-amber-400"],
      ];
  const cols = x.sales
    ? [["assigned", "New leads"], ["worked", "Worked on"], ["booked", "Meetings"], ["missed", "Follow-ups missed"]]
    : [["submitted", "Sent for review"], ["approved", "Approved"], ["late", "Late at 8 PM"], ["on_hold", "On hold"], ["activity", "Updates"]];
  const total = x.sales ? x.t.worked + x.t.booked : x.t.submitted + x.t.approved;
  return (
    <article className="card p-5">
      <header className="flex flex-wrap items-center gap-3">
        <Avatar name={x.name} />
        <div className="min-w-0">
          <p className="text-[16px] font-medium">{x.name}</p>
          <p className="text-xs text-muted">
            {x.sales ? "Sales" : `${x.role} · ${x.team}`} · {monthName(month)} · {plural(n, "day")} reported
          </p>
        </div>
      </header>
      <p className="mt-4 rounded-lg bg-panel-2 px-3 py-2.5 text-sm">
        {x.sales
          ? `${plural(x.t.assigned, "new lead")}, worked on ${plural(x.t.worked, "lead")}, booked ${plural(x.t.booked, "meeting")} this month.`
          : `Sent ${plural(x.t.submitted, "task")} for review and got ${x.t.approved} approved this month.`}
        {x.quietDays ? ` ${plural(x.quietDays, "day")} with no updates in the CRM.` : ""}
        {!total && !n ? " Nothing saved yet." : ""}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map(([l, v, cls]) => (
          <div key={l} className={`rounded-xl px-3.5 py-3 ${cls}`}>
            <p className="text-xs">{l}</p>
            <p className="text-[28px] font-medium leading-tight tabular-nums">{v}</p>
          </div>
        ))}
      </div>
      <Box icon="calendar" title="Day by day">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="text-[11px] text-muted">
              <tr>
                <th className="py-2 font-medium">Day</th>
                {cols.map(([k, l]) => (
                  <th key={k} className="px-2 py-2 text-center font-medium">{l}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...x.days].reverse().map((d) => (
                <tr key={d.day} className="border-t border-line">
                  <td className="py-2">
                    <Link href={dayHref(d.day)} className="hover:underline">{shortDay(d.day)}</Link>
                  </td>
                  {cols.map(([k]) => (
                    <td key={k} className={`px-2 py-2 text-center tabular-nums ${!d[k] ? "text-muted/50" : k === "late" || k === "missed" ? "text-rose-400" : ""}`}>{d[k]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Box>
    </article>
  );
}

export default async function ReportsPage({ searchParams }) {
  const me = await requireMember(canSeeReports);
  const { view, day: asked, month: askedMonth, team: pickedTeam, only, person } = await searchParams;
  const today = todayIST();
  const isMonth = view === "month";
  const pill = (on) => `rounded-full px-3 py-1.5 ${on ? "bg-ink text-panel" : "bg-panel-2 text-muted hover:text-ink"}`;
  const tabs = (
    <nav className="flex w-fit gap-1 rounded-full bg-panel-2 p-1 text-xs">
      <Link href="/reports" className={`rounded-full px-3 py-1.5 ${!isMonth ? "bg-ink text-panel" : "text-muted hover:text-ink"}`}>Day</Link>
      <Link href={`/reports?view=month${person ? `&person=${person}` : ""}`} className={`rounded-full px-3 py-1.5 ${isMonth ? "bg-ink text-panel" : "text-muted hover:text-ink"}`}>Month</Link>
    </nav>
  );

  /* ------------------------------ Month ------------------------------ */
  if (isMonth) {
    const month = /^\d{4}-\d{2}$/.test(askedMonth || "") && askedMonth <= today.slice(0, 7) ? askedMonth : today.slice(0, 7);
    const { days, missingTable } = await getMonth(month);
    const people = monthTotals(days, me);
    const picked = people.find((x) => x.id === person) || people[0];
    const href = (q) => {
      const params = new URLSearchParams(Object.entries({ view: "month", month: month === today.slice(0, 7) ? "" : month, person: picked?.id, ...q }).filter(([, v]) => v));
      return `/reports?${params}`;
    };
    return (
      <div className="page max-w-6xl">
        <PageTop
          title="Monthly report"
          sub={`${monthName(month)} · ${plural(days.length, "day")} saved (each day is saved at 8 PM)`}
          right={
            <div className="flex flex-wrap items-center gap-2">
              {tabs}
              <Link href={href({ month: shiftMonth(month, -1) })} className="btn-ghost btn-sm"><Icon name="back" size={13} /> Previous month</Link>
              {month < today.slice(0, 7) && <Link href={href({ month: shiftMonth(month, 1) === today.slice(0, 7) ? "" : shiftMonth(month, 1) })} className="btn-ghost btn-sm">Next month</Link>}
            </div>
          }
        />
        {missingTable && <p className="mb-4 rounded-xl bg-amber-400/10 px-4 py-3 text-sm text-amber-400">Run migration 048 in Supabase so each day can be saved.</p>}
        {!people.length ? (
          <div className="card p-8 text-center text-sm text-muted">No saved days in {monthName(month)} yet. The first one is saved at 8 PM today.</div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
            <PeopleList
              people={people}
              picked={picked.id}
              href={href}
              badge={(x) => <Num n={x.sales ? x.t.worked : x.t.submitted} cls="bg-emerald-400/10 text-emerald-400" />}
            />
            <MonthCard x={picked} month={month} dayHref={(d) => `/reports?day=${d}&person=${picked.id}`} />
          </div>
        )}
      </div>
    );
  }

  /* ------------------------------ Day ------------------------------ */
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

  return (
    <div className="page max-w-6xl">
      <PageTop
        title="Daily report"
        sub={`${nice(day)} · ${!report ? "No report saved for this day" : report.locked ? `Locked at ${time(report.locked_at)}, no changes after this` : "Live, locks at 8:00 PM"}`}
        right={
          <div className="flex flex-wrap items-center gap-2">
            {tabs}
            <Link href={href({ day: shift(day, -1) })} className="btn-ghost btn-sm">
              <Icon name="back" size={13} /> Previous day
            </Link>
            <form action="/reports" className="flex items-center gap-2">
              <input type="date" name="day" defaultValue={day} max={today} className="field w-auto py-1.5 text-sm" />
              {picked && <input type="hidden" name="person" value={picked.id} />}
              <button className="btn-ghost btn-sm">Open</button>
            </form>
            {day < today && (
              <Link href={href({ day: shift(day, 1) === today ? "" : shift(day, 1) })} className="btn-ghost btn-sm">
                Next day
              </Link>
            )}
          </div>
        }
      />
      {report?.missingTable && <p className="mb-4 rounded-xl bg-amber-400/10 px-4 py-3 text-sm text-amber-400">Run migration 048 in Supabase so the 8 PM report can be saved. Until then this page is live only.</p>}
      {!report ? (
        <div className="card p-8 text-center text-sm text-muted">Reports are saved from the day this started. Pick another day.</div>
      ) : (
        <>
          <section className="card mb-4 p-4">
            <p className="text-xs text-muted">Whole team{day === today ? " today" : ""}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-[13px]">
              <span className="rounded-full bg-emerald-400/10 px-3 py-1 text-emerald-400">{sum("submitted")} sent for review</span>
              <span className="rounded-full bg-emerald-400/10 px-3 py-1 text-emerald-400">{sum("approved")} approved</span>
              <span className="rounded-full bg-panel-2 px-3 py-1">{sum("in_progress")} in progress</span>
              <span className="rounded-full bg-rose-400/10 px-3 py-1 text-rose-400">{sum("late")} late</span>
              <span className="rounded-full bg-violet-400/10 px-3 py-1 text-violet-300">{sum("with_manager")} with manager</span>
              <span className="rounded-full bg-amber-400/10 px-3 py-1 text-amber-400">{sum("on_hold")} on hold</span>
            </div>
          </section>

          <nav className="mb-4 flex flex-wrap items-center gap-2 text-xs">
            <Link href={href({ team: "", person: "" })} className={pill(!team)}>
              Everyone
            </Link>
            {teams.map((x) => (
              <Link key={x} href={href({ team: x, person: "" })} className={pill(team === x)}>
                {x}
              </Link>
            ))}
            <Link href={href({ only: attention ? "" : "attention", person: "" })} className={`ml-auto rounded-full px-3 py-1.5 ${attention ? "bg-rose-400/20 text-rose-300" : "bg-panel-2 text-muted hover:text-ink"}`}>
              {attention ? "✓ " : ""}Only late, on hold or missed follow-ups
            </Link>
          </nav>

          {shown.length ? (
            <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
              <PeopleList people={shown} picked={picked.id} href={href} badge={dayBadge} />
              {picked.sales ? <SalesCard p={picked} day={day} /> : <PersonCard p={picked} report={report} day={day} />}
            </div>
          ) : (
            <div className="card p-8 text-center text-sm text-muted">Nobody here.</div>
          )}
        </>
      )}
    </div>
  );
}
