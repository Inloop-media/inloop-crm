// One task, laid out like a project tool: the title and where it stands (a progress line), the brief,
// the work and the activity on the left; what to do now and the details on the right.
import Link from "next/link";
import { AskPanel, ReplyBox } from "@/components/AskUpdate";
import FileThumb from "@/components/FileThumb";
import Linkify from "@/components/Linkify";
import Icon from "@/components/Icon";
import { Avatar } from "@/components/ui";
import { HoldPanel, LeadReviewPanel, MainAction, ReopenPanel, ReviewPanel, TaskAdmin, TaskFiles } from "@/components/TaskForms";
import DriveUploads from "@/components/DriveUploads";
import FeedbackEdit from "@/components/FeedbackEdit";
import PostKit from "@/components/PostKit";
import RawActions from "@/components/RawActions";
import RawRequest from "@/components/RawRequest";
import { KIND_COLOR, OPEN_TASK, TASK_STATUSES, postDateOf, taskKindLabel } from "@/lib/constants";
import { ago } from "@/lib/format";

export const EVENT = {
  created: (d) => `gave it to ${d.to || "—"}`,
  edited: (d) => {
    if (d.to) return d.forwarded ? `passed it on to ${d.to}` : `reassigned it to ${d.to}`;
    const L = { title: "title", brief: "brief", notes: "notes", kind: "type", priority: "priority", due_at: "due date" };
    const what = (d.fields || []).map((f) => L[f]).filter(Boolean);
    return what.length ? `changed the ${what.join(", ").replace(/, ([^,]*)$/, " and $1")}` : "changed the details";
  },
  status: (d) => `moved it to ${TASK_STATUSES[d.to]?.label || String(d.to || "").replace("_", " ")}`,
  file: (d) => `uploaded ${d.name}`,
  note: () => "added a note",
  instruction: () => "added a note for the task",
  ask: (d) => `asked ${d.to_name || "someone"} for an update`,
  ask_reply: () => "replied with an update",
  hold: () => "put it on hold",
  resume: () => "picked it back up",
  reference: (d) => `added ${d.name}`,
  send_back: () => "sent it back for changes",
  reopened: () => "reopened it (it was approved)",
  feedback_edited: () => "edited the “What to change” note",
  lead_ok: () => "checked it — sent to the manager",
  share_client: () => "shared it with the client",
  ready: () => "approved it — sent to the CBO to share",
  approve: () => "approved it",
  client_ok: () => "marked it approved by the client",
  client_changes: () => "sent it back — the client asked for changes",
  reassign: (d) => `gave revision ${d.revision || ""}`,
  raw_requested: (d) => `asked ${d.to || "Production"} for ${d.what || "raw files"}`,
  raw_ready: () => "uploaded the raw files from the shoot",
  reshoot: (d) => `asked ${d.to || "Production"} for a re-shoot`,
  from_requirement: (d) => `made it from ${d.from ? `${d.from.split(" ")[0]}'s` : "a"} requirement — once approved, it goes back to them`,
  posted: () => "marked it posted",
  unposted: (d) => `undid the post${d.reason ? ` — “${d.reason}”` : ""}`,
};

const RAW_STATE = {
  assigned: ["Waiting for the shoot", "bg-amber-500/12 text-amber-600 dark:text-amber-400"],
  in_progress: ["Shooting now", "bg-sky-500/12 text-sky-600 dark:text-sky-400"],
  revision: ["Re-shoot asked", "bg-rose-500/12 text-rose-500"],
  on_hold: ["On hold", "bg-panel-2 text-muted"],
};
const rawReady = (r) => ["completed", "client_rejected", "sent_to_client", "done"].includes(r.status);

/** The raw photos / footage asked from Production for this task, with what they uploaded. `act`: the viewer may
 * ask Production for an update or a re-shoot (the person doing the task, managers). */
function RawFiles({ raws, act = false }) {
  return (
    <section className="rounded-[22px] border border-line bg-panel p-6 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_8px_24px_-12px_rgb(16_24_40/0.12)]">
      <header className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.01em]">
          <Icon name="video" size={15} className="text-brand" /> Raw from Production
        </h2>
        <span className="text-[12px] text-muted">{raws.filter(rawReady).length} of {raws.length} ready</span>
      </header>
      <ul className="flex flex-col gap-4">
        {raws.map((r) => {
          const ready = rawReady(r);
          const [label, cls] = ready ? ["Uploaded", "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"] : RAW_STATE[r.status] || [r.status, "bg-panel-2 text-muted"];
          const latest = r.files.filter((f) => f.revision === Math.max(...r.files.map((x) => x.revision)));
          const media = latest.filter((f) => f.storage_path || f.drive);
          const links = latest.filter((f) => !f.storage_path && !f.drive);
          const notes = r.notes || [];
          return (
            <li key={r.id} className="rounded-2xl bg-panel-2/60 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{r.title}</span>
                <span className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${cls}`}>
                  {ready && <Icon name="check" size={11} />}
                  {label}
                </span>
              </div>
              <p className="mt-1 flex items-center gap-1.5 text-[12px] text-muted">
                <Avatar name={r.assignee?.name || "?"} size={18} /> {r.assignee?.name || "Production"}
                {r.due_at && !ready && <> · needed by {dueFmt.format(new Date(r.due_at))}</>}
              </p>
              {links.length > 0 && (
                <ul className="mt-3 flex flex-col gap-2">
                  {links.map((f) => (
                    <li key={f.id}>
                      <a href={f.href} target="_blank" rel="noreferrer" className="group flex items-center gap-3 rounded-xl border border-line bg-panel px-3 py-2.5 text-[13px] transition hover:border-brand/40">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand/10 text-brand">
                          <Icon name="link" size={14} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{/drive\.google|docs\.google/.test(f.href) ? "Google Drive" : /dropbox/.test(f.href) ? "Dropbox" : f.name}</span>
                          <span className="block truncate text-[11.5px] text-muted">{f.href}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1 text-[12px] font-medium text-brand">
                          Open <Icon name="external" size={12} />
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              {notes.map((n) => (
                <p key={n.id} className="mt-3 whitespace-pre-wrap rounded-xl bg-panel px-3 py-2.5 text-[13px] text-ink/85">
                  <span className="mb-0.5 block text-[11px] text-muted">{n.actor?.name?.split(" ")[0] || "Production"}&apos;s note</span>
                  <Linkify text={n.data.text} />
                </p>
              ))}
              {r.status === "revision" && r.feedback && (
                <p className="mt-3 whitespace-pre-wrap rounded-xl bg-rose-500/[0.07] px-3 py-2.5 text-[13px] text-ink/85">
                  <span className="mb-0.5 block text-[11px] text-rose-500">Re-shoot asked</span>
                  <Linkify text={r.feedback} />
                </p>
              )}
              {r.ask && (
                <div className="mt-3 rounded-xl bg-panel px-3 py-2.5 text-[12.5px]">
                  <p className="text-muted">
                    {r.ask.by.split(" ")[0]} asked {r.assignee?.name.split(" ")[0] || "Production"} · {stamp(r.ask.at)}
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words">{r.ask.text}</p>
                  {r.ask.reply ? (
                    <p className="mt-1.5 whitespace-pre-wrap break-words border-l-2 border-emerald-500 pl-2">
                      <span className="text-emerald-500">{r.assignee?.name.split(" ")[0]}:</span> <Linkify text={r.ask.reply.text} />
                    </p>
                  ) : (
                    <p className="mt-1 text-amber-500">No reply yet</p>
                  )}
                </div>
              )}
              {media.length > 0 ? (
                <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                  {media.map((f) => (
                    <li key={f.id}>
                      <a href={f.download || f.href} className="group block overflow-hidden rounded-xl border border-line bg-panel transition hover:border-brand/40">
                        <FileThumb f={f} className="aspect-[4/3] w-full" iconSize={18} />
                        <span className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px]">
                          <span className="min-w-0 flex-1 truncate">{f.name}</span>
                          <Icon name="download" size={12} className="text-muted group-hover:text-brand" />
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                !links.length &&
                !notes.length && <p className="mt-3 rounded-xl border border-dashed border-line-strong px-3 py-2.5 text-[12px] text-faint">Files show up here when {r.assignee?.name.split(" ")[0] || "they"} uploads them.</p>
              )}
              {act && <RawActions raw={r} ready={ready} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const STEPS = ["To do", "In progress", "Submitted", "Ready for client", "Shared", "Approved"];
const STEP_OF = { assigned: 0, revision: 0, in_progress: 1, completed: 2, client_rejected: 2, ready: 3, sent_to_client: 4, done: 5 };
const IST = "Asia/Kolkata";
const dueFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const nowMs = () => Date.now();
const stampFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
/** "11 Dec 2026, 4:05 pm" — when a step was taken. */
const stamp = (d) => stampFmt.format(new Date(d));
const postFmt = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });

/** Where the task is: To do → In progress → Submitted → With client → Approved. */
function Stepper({ status }) {
  const at = STEP_OF[status] ?? 0;
  const held = status === "on_hold";
  return (
    <ol className="flex items-center gap-2 overflow-x-auto">
      {STEPS.map((s, i) => {
        const done = i < at || status === "done";
        const now = i === at && status !== "done";
        return (
          <li key={s} className="flex flex-1 items-center gap-2">
            <span
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold transition ${
                done ? "bg-emerald-500 text-white" : now ? (held ? "bg-slate-400 text-white ring-4 ring-slate-400/20" : "bg-amber-400 text-white ring-4 ring-amber-400/20") : "bg-panel-2 text-faint"
              }`}
            >
              {done ? <Icon name="check" size={13} /> : i + 1}
            </span>
            <span className={`whitespace-nowrap text-[12.5px] ${now ? "font-semibold text-ink" : done ? "text-ink/70" : "text-faint"}`}>
              {s}
              {now && held && <span className="font-normal text-muted"> · on hold</span>}
            </span>
            {i < STEPS.length - 1 && <span className={`h-[2px] min-w-4 flex-1 rounded-full ${done ? "bg-emerald-500" : "bg-line"}`} />}
          </li>
        );
      })}
    </ol>
  );
}

function Prop({ label, children }) {
  return (
    <div className="flex items-center gap-3 border-b border-line py-3 last:border-0">
      <span className="w-24 shrink-0 text-[12.5px] text-muted">{label}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2 text-[13.5px]">{children}</span>
    </div>
  );
}

function Card({ title, sub, children, className = "" }) {
  return (
    <section className={`rounded-[22px] border border-line bg-panel p-6 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_8px_24px_-12px_rgb(16_24_40/0.12)] ${className}`}>
      {title && (
        <header className="mb-4 flex items-baseline justify-between gap-3">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
          {sub && <span className="text-[12px] text-muted">{sub}</span>}
        </header>
      )}
      {children}
    </section>
  );
}

/**
 *   task    getTask(): with files, events, brand, assignee, assigner
 *   head    may manage tasks (review, edit)
 *   mine    the viewer is doing this task
 *   admin   can step in for anyone: the team lead's check, or the person doing it
 *   people  who it can be given to (for heads)
 *   canReview  may check this one (canReviewTask) — not their own work, nor work another manager gave
 *   rights  what the viewer can do with finished work (reviewRights)
 */
export default function TaskView({ task, head, mine, leadCheck = false, ask = { targets: [], list: [], mine: null }, admin = false, people = [], editFeedback = false, crew = [], canReopen = false, canReview = false, campaigns = [], rights = { share: false, final: false } }) {
  // Files sent with the latest "send back" show with what to change; the rest are the brief's
  const backAt = task.events.find((e) => ["send_back", "client_changes", "reassign"].includes(e.type))?.created_at || "";
  const isFeedbackFile = (f) => f.role === "reference" && task.revision > 0 && f.revision === task.revision && backAt && Date.parse(f.created_at) >= Date.parse(backAt);
  const feedbackFiles = task.files.filter(isFeedbackFile);
  const refs = task.files.filter((f) => f.role === "reference" && !isFeedbackFile(f));
  const showFeedback = task.feedback && ["revision", "assigned", "in_progress"].includes(task.status);
  const st = TASK_STATUSES[task.status] || { label: task.status, color: "#94a3b8" };
  const kc = KIND_COLOR[task.kind] || "#64748b";
  const lateMs = task.due_at && OPEN_TASK.includes(task.status) ? nowMs() - new Date(task.due_at).getTime() : 0;
  const lateDays = lateMs > 0 ? Math.floor(lateMs / 864e5) : -1;
  const heldBy = task.events.find((e) => e.type === "hold")?.actor?.name || "";
  const raws = task.raws || [];
  // Opened from the content calendar by someone who isn't on the task: look and download only
  const viewer = !head && !mine && !leadCheck;
  // Finished work shows the review buttons only to the people who can check it
  const reviewable = canReview || !["completed", "client_rejected"].includes(task.status);
  // The day the post goes live on the brand's calendar (tasks given from the content calendar)
  const postOn = postDateOf(task);
  const waitingRaw = raws.filter((r) => !rawReady(r));
  const back = head ? { href: "/tasks", label: "Tasks" } : { href: "/tasks", label: "My tasks" };

  return (
    <div className="page !max-w-[1440px]">
      <nav className="rise mb-4 flex items-center gap-1.5 text-[13px] text-muted">
        <Link href={back.href} className="flex items-center gap-1.5 hover:text-ink">
          <Icon name="tasks" size={13} /> {back.label}
        </Link>
        <Icon name="chevron" size={12} className="-rotate-90 text-faint" />
        {head ? (
          <Link href={`/brands/${task.brand_id}`} className="hover:text-ink">
            {task.brand?.name}
          </Link>
        ) : (
          <span>{task.brand?.name}</span>
        )}
      </nav>

      <div className="rise grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-5">
          {/* Title + where it stands */}
          <section className="relative overflow-hidden rounded-[22px] border border-line bg-panel p-7 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_8px_24px_-12px_rgb(16_24_40/0.12)]">
            <span className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full blur-3xl" style={{ background: `color-mix(in srgb, ${st.color} 18%, transparent)` }} />
            <div className="relative flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] font-semibold" style={{ background: `color-mix(in srgb, ${kc} 12%, transparent)`, color: kc }}>
                {taskKindLabel(task.kind)}
              </span>
              {task.priority === "high" && <span className="rounded-lg bg-rose-500/10 px-2 py-1 text-[11.5px] font-semibold text-rose-500">Urgent</span>}
              {lateDays >= 0 && <span className="rounded-lg bg-rose-500/10 px-2 py-1 text-[11.5px] font-semibold text-rose-500">{lateDays ? `${lateDays} day${lateDays > 1 ? "s" : ""} late` : "Late"}</span>}
              {task.revision > 0 && <span className="rounded-lg bg-panel-2 px-2 py-1 text-[11.5px] font-semibold text-muted">Version {task.revision + 1}</span>}
              {postOn && task.status !== "done" && (
                <span className="flex items-center gap-1 rounded-lg bg-sky-500/10 px-2 py-1 text-[11.5px] font-semibold text-sky-600 dark:text-sky-400">
                  <Icon name="calendar" size={11} /> Goes live {postFmt.format(new Date(`${postOn}T00:00:00Z`))}
                </span>
              )}
            </div>
            <h1 className="relative mt-3 text-[30px] font-semibold leading-tight tracking-[-0.025em] md:text-[34px]">{task.title}</h1>
            <div className="relative mt-7">
              <Stepper status={task.status} />
            </div>
          </section>

          {showFeedback && (
            <section className="rounded-[22px] border border-rose-400/30 bg-rose-500/[0.06] p-6">
              <p className="flex items-center gap-2 text-[14px] font-semibold text-rose-600 dark:text-rose-400">
                <Icon name="refresh" size={15} /> What to change
              </p>
              <FeedbackEdit taskId={task.id} text={task.feedback} canEdit={editFeedback} />
              {feedbackFiles.length > 0 && (
                <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {feedbackFiles.map((f) => (
                    <li key={f.id} className="overflow-hidden rounded-xl border border-line bg-panel">
                      <a href={f.href} target="_blank" rel="noreferrer" className="block">
                        <FileThumb f={f} className="aspect-[4/3] w-full bg-panel-2" />
                      </a>
                      <a href={f.download || f.href} target={f.download ? undefined : "_blank"} rel="noreferrer" className="flex items-center gap-1.5 px-2.5 py-2 text-[12px] text-muted hover:text-ink">
                        <span className="min-w-0 flex-1 truncate">{f.name}</span>
                        <Icon name={f.download ? "download" : "external"} size={13} />
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {task.forTask && (
            <section className="flex items-center gap-4 rounded-[22px] bg-[#18181b] p-5 text-white shadow-[0_24px_50px_-28px_rgb(0_0_0/0.7)]">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-white">
                <Icon name="video" size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11.5px] text-white/60">This shoot is for</p>
                <p className="truncate text-[15px] font-medium">{task.forTask.title}</p>
                <p className="text-[12px] text-white/60">
                  {task.forTask.assignee?.name || "The team"} is waiting — upload the raw files and press Submit; they&apos;re notified right away.
                </p>
              </div>
              {head && (
                <Link href={`/tasks/${task.forTask.id}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/15 hover:bg-white/25" aria-label="Open that task">
                  <Icon name="arrow" size={14} className="-rotate-45" />
                </Link>
              )}
            </section>
          )}

          {task.kind === "posting" && task.post_item_id && (
            <section className="rounded-[22px] border border-line bg-panel p-6 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_8px_24px_-12px_rgb(16_24_40/0.12)]">
              <PostKit itemId={task.post_item_id} />
            </section>
          )}

          {raws.length > 0 && <RawFiles raws={raws} act={mine || head} />}
          {head && crew.length > 0 && !["shoot", "posting"].includes(task.kind) && OPEN_TASK.includes(task.status) && <RawRequest task={task} crew={crew} mine={mine} />}

          {(task.notes || (task.instructions || []).length > 0) && (
            <section className="rounded-[22px] border border-amber-500/30 bg-amber-500/[0.07] p-6">
              <p className="flex items-center gap-2 text-[14px] font-semibold text-amber-600 dark:text-amber-400">
                <Icon name="brief" size={15} /> Notes
              </p>
              {task.notes && (
                <p className="mt-2 whitespace-pre-wrap break-words text-[14.5px] leading-relaxed">
                  <Linkify text={task.notes} />
                </p>
              )}
              {(task.instructions || []).map((n) => (
                <div key={n.id} className="mt-3 border-t border-amber-500/20 pt-3 first:mt-2 first:border-0 first:pt-0">
                  <p className="whitespace-pre-wrap break-words text-[14.5px] leading-relaxed">
                    <Linkify text={n.data.text} />
                  </p>
                  <p className="mt-1 text-[11.5px] text-muted">
                    {n.actor?.name || "—"} · {ago(n.created_at)}
                  </p>
                </div>
              ))}
            </section>
          )}

          {(task.brief || refs.length > 0) && (
            <Card title="Brief">
              {task.brief && <p className="whitespace-pre-wrap break-words text-[14.5px] leading-relaxed text-ink/85"><Linkify text={task.brief} /></p>}
              {refs.length > 0 && (
                <div className={task.brief ? "mt-5" : ""}>
                  <p className="mb-2 text-[12px] font-medium text-muted">{task.forTask ? "References from the post's brief" : `Files from ${task.assigner?.name.split(" ")[0] || "the person who gave it"}`}</p>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {refs.map((f) => (
                      <li key={f.id}>
                        <a href={f.download || f.href} target={f.download ? undefined : "_blank"} rel="noreferrer" className="flex items-center gap-3 rounded-xl border border-line bg-panel-2/60 px-3 py-2.5 text-[13px] transition hover:border-brand/40">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-panel text-muted">
                            <Icon name={f.storage_path ? "file" : "link"} size={14} />
                          </span>
                          <span className="min-w-0 flex-1 truncate">{f.name}</span>
                          <Icon name={f.download ? "download" : "external"} size={14} className="text-muted" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          )}

          {(task.folders || []).length > 0 && (
            <Card title="Google Drive folders" sub={mine ? "Where to upload what" : "Where this work is saved"}>
              <DriveUploads task={task} canUpload={mine || head} canShare={head} />
            </Card>
          )}

          <Card title={mine ? "Your work" : "Work"} sub={mine ? "Files, a link or a note — then submit" : "Files, links and notes, by version"}>
            <TaskFiles task={task} canUpload={mine || head} canDownload={!mine} />
          </Card>

          <Card title="Activity" sub={`${task.events.length} update${task.events.length === 1 ? "" : "s"}`}>
            <ol className="relative flex flex-col gap-5 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-line">
              {task.events.map((e) => (
                <li key={e.id} className="relative flex gap-3">
                  <span className="relative z-[1] rounded-full ring-4 ring-panel">
                    <Avatar name={e.actor?.name || e.data?.by || "CRM"} size={28} />
                  </span>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <p className="text-[13.5px]">
                      <span className="font-medium">{e.actor?.name || e.data?.by || "CRM"}</span> <span className="text-ink/75">{(EVENT[e.type] || (() => e.type))(e.data || {})}</span>
                    </p>
                    {(e.data?.feedback || e.data?.reason || (["note", "ask", "ask_reply"].includes(e.type) && e.data?.text)) && <p className="mt-1.5 max-h-64 overflow-y-auto overscroll-contain whitespace-pre-wrap break-words rounded-xl bg-panel-2 px-3 py-2 text-[13px] text-ink/80"><Linkify text={e.data.feedback || e.data.reason || e.data.text} /></p>}
                    <p className="mt-0.5 text-[11.5px] text-faint">
                      {stamp(e.created_at)} <span className="text-faint/70">· {ago(e.created_at)}</span>
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        {/* Right: what to do now + the details */}
        <aside className="flex flex-col gap-5 lg:sticky lg:top-4">
          <Card>
            <div className="flex flex-col gap-3">
              {ask.mine && <ReplyBox taskId={task.id} ask={ask.mine} />}
              {mine && task.kind !== "posting" && <MainAction task={task} />}
              {mine && task.kind === "posting" && task.status !== "done" && <p className="text-center text-[12.5px] text-muted">Post it, then press “Mark as posted” in the post kit.</p>}
              {leadCheck && <LeadReviewPanel task={task} />}
              {admin && !mine && !leadCheck && task.with_lead && <p className="rounded-xl bg-amber-500/10 px-3 py-2.5 text-[12.5px] text-amber-700 dark:text-amber-300">The team lead hasn&apos;t checked this yet. You can decide for them — they&apos;ll be told.</p>}
              {head && !admin && !mine && !leadCheck && task.with_lead && <p className="rounded-xl bg-panel-2 px-3 py-2.5 text-center text-[12.5px] text-muted">With the team lead for a check first — it comes to your To check once they approve.</p>}
              {head && !mine && !leadCheck && (admin || !task.with_lead) && task.status !== "on_hold" && (reviewable ? <ReviewPanel task={task} people={people} rights={rights} /> : <p className="rounded-xl bg-panel-2 px-3 py-2.5 text-center text-[12.5px] text-muted">Submitted. {task.assigner?.name.split(" ")[0] || "Their manager"} checks it.</p>)}
              {head && mine && reviewable && ["completed", "ready", "client_rejected", "sent_to_client"].includes(task.status) && <ReviewPanel task={task} people={people} rights={rights} />}
              {canReopen && task.status === "done" && <ReopenPanel task={task} />}
              {mine && waitingRaw.length > 0 && (
                <p className="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2.5 text-[12.5px] text-amber-700 dark:text-amber-300">
                  <Icon name="clock" size={14} className="mt-0.5 shrink-0" />
                  Waiting for raw files from {waitingRaw.map((r) => r.assignee?.name.split(" ")[0]).filter(Boolean).join(", ") || "Production"} — you&apos;ll get a notification when they&apos;re uploaded.
                </p>
              )}
              {admin && !mine && task.kind !== "posting" && OPEN_TASK.includes(task.status) && (
                <details className="group rounded-xl border border-line px-3.5 py-2.5">
                  <summary className="flex cursor-pointer list-none items-center justify-between text-[13px] font-medium">
                    {task.assignee ? `Do it for ${task.assignee.name.split(" ")[0]}` : "Do it yourself"}
                    <Icon name="chevron" size={13} className="text-muted transition group-open:rotate-180" />
                  </summary>
                  <div className="mt-3">
                    <MainAction task={task} behalf />
                  </div>
                </details>
              )}
              {viewer ? <p className="text-center text-[12.5px] text-muted">You can see this task and download its files. {task.assignee ? `${task.assignee.name.split(" ")[0]} has it.` : ""}</p> : <HoldPanel task={task} heldBy={heldBy} />}
              <AskPanel taskId={task.id} status={task.status} late={lateDays >= 0} targets={ask.targets} asks={ask.list} />
            </div>
          </Card>

          <Card className="!py-2">
            <Prop label="Status">
              <span className="flex items-center gap-1.5 rounded-lg px-2 py-0.5 text-[12.5px] font-medium" style={{ background: `color-mix(in srgb, ${st.color} 15%, transparent)`, color: `color-mix(in oklab, ${st.color} 65%, var(--color-ink))` }}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: st.color }} />
                {st.label}
              </span>
            </Prop>
            <Prop label="Assignee">
              {task.assignee ? (
                <>
                  <Avatar name={task.assignee.name} size={22} /> {task.assignee.name}
                </>
              ) : (
                <span className="text-faint">Nobody</span>
              )}
            </Prop>
            <Prop label="Due">
              {task.due_at ? <span className={lateDays >= 0 ? "font-medium text-rose-500" : ""}>{dueFmt.format(new Date(task.due_at))}</span> : <span className="text-faint">No date</span>}
            </Prop>
            {postOn && (
              <Prop label="Post date">
                <span className="flex flex-col">
                  <span className="font-medium">{postFmt.format(new Date(`${postOn}T00:00:00Z`))}</span>
                  <span className="text-[11.5px] text-muted">When it goes live — plan around it if you&apos;re running late</span>
                </span>
              </Prop>
            )}
            <Prop label="Priority">
              <span className="flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${task.priority === "high" ? "bg-rose-500" : task.priority === "low" ? "bg-slate-400" : "bg-amber-400"}`} />
                {task.priority === "high" ? "Urgent" : task.priority === "low" ? "Low" : "Normal"}
              </span>
            </Prop>
            <Prop label="Brand">
              <span className="grid h-5 w-5 place-items-center rounded-md bg-ink text-[10px] font-bold text-panel">{(task.brand?.name || "?")[0]}</span>
              {head ? (
                <Link href={`/brands/${task.brand_id}`} className="truncate hover:text-brand">
                  {task.brand?.name}
                </Link>
              ) : (
                <span className="truncate">{task.brand?.name}</span>
              )}
            </Prop>
            {task.campaign_id && campaigns.some((c) => c.id === task.campaign_id) && (
              <Prop label="Campaign">
                <a href={`/tasks?brand=${task.brand_id}&campaign=${task.campaign_id}`} className="hover:underline">
                  {campaigns.find((c) => c.id === task.campaign_id).name}
                </a>
              </Prop>
            )}
            <Prop label="Type">{taskKindLabel(task.kind)}</Prop>
            {task.assigner && (
              <Prop label="Given by">
                <Avatar name={task.assigner.name} size={22} /> {task.assigner.name}
              </Prop>
            )}
          </Card>

          {head && (
            <details className="group rounded-[22px] border border-line bg-panel p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between text-[14px] font-semibold">
                Edit task
                <Icon name="chevron" size={14} className="text-muted transition group-open:rotate-180" />
              </summary>
              <div className="mt-4">
                <TaskAdmin task={task} people={people} campaigns={campaigns} />
              </div>
            </details>
          )}
        </aside>
      </div>
    </div>
  );
}
