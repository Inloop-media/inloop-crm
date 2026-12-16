import Link from "next/link";
import Icon from "@/components/Icon";
import { PageTop } from "@/components/Desk";
import { requireMember } from "@/lib/auth";
import { canSeeReports } from "@/lib/permissions";
import { forViewer, getReport, isDay, todayIST } from "@/lib/dailyReport";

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

export default async function ReportsPage({ searchParams }) {
  const me = await requireMember(canSeeReports);
  const { day: asked, team: pickedTeam, only } = await searchParams;
  const today = todayIST();
  const day = isDay(asked) && asked <= today ? asked : today;
  const report = forViewer(await getReport(day), me);
  const everyone = report?.people || [];
  const teams = [...new Set(everyone.map((p) => p.team))];
  const team = teams.includes(pickedTeam) ? pickedTeam : "";
  const attention = only === "attention";
  const shown = everyone.filter((p) => (!team || p.team === team) && (!attention || p.counts.late || p.counts.on_hold));
  const sum = (k) => everyone.reduce((n, p) => n + (p.counts[k] || 0), 0);
  const href = (q) => {
    const params = new URLSearchParams(Object.entries({ day: day === today ? "" : day, team, only: attention ? "attention" : "", ...q }).filter(([, v]) => v));
    return `/reports${params.size ? `?${params}` : ""}`;
  };
  const pill = (on) => `rounded-full px-3 py-1.5 ${on ? "bg-ink text-panel" : "bg-panel-2 text-muted hover:text-ink"}`;

  return (
    <div className="page max-w-5xl">
      <PageTop
        title="Daily report"
        sub={`${nice(day)} · ${!report ? "No report saved for this day" : report.locked ? `Locked at ${time(report.locked_at)}, no changes after this` : "Live, locks at 8:00 PM"}`}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Link href={href({ day: shift(day, -1) })} className="btn-ghost btn-sm">
              <Icon name="back" size={13} /> Previous day
            </Link>
            <form action="/reports" className="flex items-center gap-2">
              <input type="date" name="day" defaultValue={day} max={today} className="field w-auto py-1.5 text-sm" />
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
            <Link href={href({ team: "" })} className={pill(!team)}>
              Everyone
            </Link>
            {teams.map((x) => (
              <Link key={x} href={href({ team: x })} className={pill(team === x)}>
                {x}
              </Link>
            ))}
            <Link href={href({ only: attention ? "" : "attention" })} className={`ml-auto rounded-full px-3 py-1.5 ${attention ? "bg-rose-400/20 text-rose-300" : "bg-panel-2 text-muted hover:text-ink"}`}>
              {attention ? "✓ " : ""}Only late or on hold
            </Link>
          </nav>

          <div className="flex flex-col gap-4">{shown.length ? shown.map((p) => <PersonCard key={p.id} p={p} report={report} day={day} />) : <div className="card p-8 text-center text-sm text-muted">Nobody here.</div>}</div>
        </>
      )}
    </div>
  );
}
