// Building blocks shared by the list pages, matching the reference layout (server-safe, no hooks):
//   PageTop     — big title + one-line summary on the left, pills / actions on the right
//   FilterPills — "All 10 · Posts 4 · Reels 3" with the active one in black
//   Section     — a white card with a title and a count badge
//   TaskLine    — one task row: ring, kind icon, title + brand, status pill, due pill, avatar, open
import Link from "next/link";
import Icon from "@/components/Icon";
import { Avatar } from "@/components/ui";
import { KIND_COLOR, OPEN_TASK, TASK_STATUSES, taskKindLabel, PRIORITIES, fromCalendar } from "@/lib/constants";

const IST = "Asia/Kolkata";
const dayKey = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: IST });
const short = new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short" });
const nowMs = () => Date.now();

export function PageTop({ title, sub, right }) {
  return (
    <header className="rise mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="page-title">{title}</h1>
        {sub && <p className="mt-2 text-[13px] text-muted">{sub}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </header>
  );
}

/** items: [{ label, count, href, on }] */
export function FilterPills({ items, className = "" }) {
  return (
    <nav className={`inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full bg-panel p-1 shadow-[var(--card-shadow)] ${className}`}>
      {items.map((it) => (
        <Link
          key={it.href}
          href={it.href}
          scroll={false}
          className={`flex shrink-0 items-center gap-1.5 rounded-full py-1.5 pl-3 text-[12px] font-medium transition ${it.count === undefined ? "pr-3" : "pr-1.5"} ${it.on ? "bg-solid text-on-solid" : it.alert ? "bg-rose-500/12 text-rose-600 ring-1 ring-rose-500/40 hover:bg-rose-500/20 dark:text-rose-400" : "text-muted hover:text-ink"}`}
        >
          {/* alert: something waiting on you (e.g. tasks given to a manager) — hard to miss */}
          {it.alert && !it.on && (
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-500 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-rose-500" />
            </span>
          )}
          {it.label}
          {it.count !== undefined && (
            <span className={`grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10px] font-semibold tabular-nums ${it.on ? "bg-white/20" : it.alert ? "bg-rose-500 text-white" : "bg-panel-2 text-muted"}`}>{it.count}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}

export function Section({ title, count, action, children, empty, className = "", id }) {
  return (
    <section id={id} className={`card min-w-0 scroll-mt-4 p-5 ${className}`}>
      <header className="mb-1 flex items-center gap-2">
        <h2 className="text-[15px] font-medium">{title}</h2>
        {count > 0 && <span className="text-[13px] tabular-nums text-muted">{count}</span>}
        {action && <span className="ml-auto">{action}</span>}
      </header>
      {count === 0 && empty ? <p className="py-4 text-[13px] text-muted">{empty}</p> : <ul className="flex flex-col">{children}</ul>}
    </section>
  );
}

const KIND_ICON = { video: "video", reel: "video", website: "link", carousel: "board", story: "sparkle", design: "sparkle", calendar: "calendar" };

function duePill(t) {
  if (!t.due_at) return { text: "No date", tone: "text-faint" };
  const ms = new Date(t.due_at).getTime() - nowMs();
  const open = OPEN_TASK.includes(t.status);
  if (open && ms < 0) {
    const d = Math.floor(-ms / 864e5);
    return { text: d ? `${d}d late` : "Late", tone: "text-rose-500" };
  }
  const k = dayKey(t.due_at);
  if (k === dayKey(nowMs())) return { text: "Today", tone: "text-amber-500" };
  if (k === dayKey(nowMs() + 864e5)) return { text: "Tomorrow", tone: "text-ink/70" };
  return { text: short.format(new Date(t.due_at)), tone: "text-muted" };
}

/**
 * One task as a calm row: what it is, whose and for which brand, and when it's due. High priority shows
 * as a small red dot, late work as a red due date. `action` replaces the open arrow on the right.
 */
/** "Given today" / "Given yesterday" / "Given 24 Nov" — when the task was handed out. */
function givenText(t) {
  if (!t.created_at) return "";
  const k = dayKey(t.created_at);
  if (k === dayKey(nowMs())) return "Given today";
  if (k === dayKey(nowMs() - 864e5)) return "Given yesterday";
  return `Given ${short.format(new Date(t.created_at))}`;
}

export function TaskLine({ t, showBrand = true, action, note, showAssignee = true, showStatus = false, calendarTag = true, showGiven = false }) {
  const s = TASK_STATUSES[t.status] || { label: t.status, color: "#94a3b8" };
  const c = KIND_COLOR[t.kind] || "#64748b";
  const due = duePill(t);
  const done = t.status === "done";
  const urgent = t.priority === "high" && !done;
  const meta = [taskKindLabel(t.kind), showBrand && t.brand?.name, showAssignee && t.assignee?.name?.split(" ")[0], showStatus && (t.status === "completed" ? "To check" : t.status === "client_rejected" ? "Client changes" : s.label), showGiven && givenText(t)].filter(Boolean);
  // Handed out today and not started yet: a small "New" tag
  const fresh = showGiven && t.status === "assigned" && t.created_at && dayKey(t.created_at) === dayKey(nowMs());
  return (
    <li className="group relative flex items-center gap-3 border-b border-line py-3 last:border-0">
      <Link href={`/tasks/${t.id}`} className="absolute inset-0 z-0" aria-label={t.title} />
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: `color-mix(in srgb, ${c} 12%, transparent)`, color: c }}>
        <Icon name={done ? "check" : KIND_ICON[t.kind] || "file"} size={15} />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`flex items-center gap-1.5 text-[14px] font-medium group-hover:text-brand ${done ? "text-muted" : ""}`}>
          {urgent && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" title="High priority" />}
          <span className="truncate">{t.title}</span>
          {fresh && <span className="shrink-0 rounded-full bg-brand px-1.5 py-px text-[10px] font-semibold text-white">New</span>}
          {t.revision > 0 && <span className="shrink-0 text-[11px] font-normal text-muted">· v{t.revision + 1}</span>}
        </span>
        <span className="flex items-center gap-1 truncate text-[12px] text-muted">
          {calendarTag && fromCalendar(t) && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-sky-500/10 px-1 text-[10.5px] font-medium text-sky-600 dark:text-sky-400" title="From the content calendar">
              <Icon name="calendar" size={10} /> Calendar
            </span>
          )}
          <span className="truncate">{meta.join(" · ")}</span>
        </span>
        {note && <span className="mt-1 line-clamp-2 block rounded-lg bg-rose-400/10 px-2 py-1 text-[11px] text-rose-400">“{note}”</span>}
        {t.status === "on_hold" && (
          <span className="mt-1 line-clamp-2 block rounded-lg bg-amber-500/10 px-2 py-1 text-[11px] text-amber-600 dark:text-amber-400">On hold{t.hold_reason ? ` — ${t.hold_reason}` : ""}</span>
        )}
      </span>
      {!done && t.status !== "on_hold" && <span className={`shrink-0 text-[12px] font-medium ${due.tone}`}>{due.text}</span>}
      {action ? (
        <span className="relative z-[1] shrink-0">{action}</span>
      ) : (
        <Icon name="chevron" size={14} className="shrink-0 -rotate-90 text-faint transition group-hover:text-ink" />
      )}
    </li>
  );
}
