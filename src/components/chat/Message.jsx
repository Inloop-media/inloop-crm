"use client";

import { useState } from "react";
import Link from "next/link";
import { tagsEveryone } from "@/lib/mentionAll";
import Icon from "@/components/Icon";
import { Avatar } from "@/components/ui";
import { Attachments, Linkified } from "@/components/BrandChat";

// One chat message, Slack style: avatar + name + time, the text (with @mentions), files, a task card,
// reactions, "N replies" for a thread, and a small toolbar (react, reply, pin, remind, edit, delete).

export const REACTIONS = ["👍", "❤️", "😂", "🎉", "👀", "✅", "🙏", "🔥"];
const IST = "Asia/Kolkata";
export const timeFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, weekday: "long", day: "numeric", month: "long" });
const shortFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const keyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: IST });
export const dayKey = (d) => keyFmt.format(new Date(d));
export const shortTime = (d) => shortFmt.format(new Date(d));
export function dayLabel(d) {
  const today = new Date();
  const k = dayKey(d);
  if (k === dayKey(today)) return "Today";
  if (k === dayKey(new Date(today.getTime() - 864e5))) return "Yesterday";
  return dayFmt.format(new Date(d));
}

const STATUS = {
  assigned: ["Assigned", "text-sky-400 bg-sky-500/10"],
  in_progress: ["In progress", "text-amber-400 bg-amber-500/10"],
  completed: ["To check", "text-violet-400 bg-violet-500/10"],
  revision: ["Changes asked", "text-rose-400 bg-rose-500/10"],
  sent_to_client: ["With client", "text-cyan-400 bg-cyan-500/10"],
  client_rejected: ["Client said no", "text-rose-400 bg-rose-500/10"],
  done: ["Done", "text-emerald-400 bg-emerald-500/10"],
};

function TaskCard({ task }) {
  if (!task) return <div className="mt-1 rounded-xl border border-dashed border-line px-3 py-2 text-[12.5px] text-muted">This task was removed.</div>;
  const [label, tone] = STATUS[task.status] || [task.status, "text-muted bg-panel-2"];
  return (
    <Link href={`/tasks/${task.id}`} className="mt-1 flex max-w-md items-center gap-3 rounded-xl border border-line bg-panel-2/60 px-3 py-2.5 transition hover:border-brand/40">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand/12 text-brand">
        <Icon name="tasks" size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium">{task.title}</span>
        <span className="block truncate text-[11.5px] text-muted">
          {[task.brand, task.assignee && `for ${task.assignee}`, task.due_at && `due ${shortTime(task.due_at)}`].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium ${tone}`}>{label}</span>
    </Link>
  );
}

/** Text with links, and @mentions of these people highlighted. */
export function RichText({ text, people, meId }) {
  const tagged = (people || []).filter((p) => p.name && text.includes(`@${p.name}`)).sort((a, b) => b.name.length - a.name.length);
  const all = tagsEveryone(text);
  if (!tagged.length && !all) return <Linkified text={text} />;
  const names = tagged.map((p) => `@${p.name}`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(${[...names, ...(all ? ["@[aA][lL][lL]\\b"] : [])].join("|")})`, "g");
  return text.split(re).map((part, i) => {
    const p = tagged.find((x) => `@${x.name}` === part) || (all && /^@all$/i.test(part) ? { id: meId } : null);
    if (!p) return <Linkified key={i} text={part} />;
    return (
      <span key={i} className={`rounded px-0.5 font-medium ${p.id === meId ? "bg-amber-400/20 text-amber-300" : "bg-brand/15 text-brand"}`}>
        {part}
      </span>
    );
  });
}

function remindTimes() {
  const now = new Date();
  const at = (days, h) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    d.setHours(h, 0, 0, 0);
    return d;
  };
  const monday = at(((8 - now.getDay()) % 7) || 7, 10);
  return [
    ["In 20 minutes", new Date(now.getTime() + 20 * 60000)],
    ["In 1 hour", new Date(now.getTime() + 60 * 60000)],
    ["In 3 hours", new Date(now.getTime() + 3 * 60 * 60000)],
    ["Tomorrow, 10 am", at(1, 10)],
    ["Next Monday, 10 am", monday],
  ];
}

function ToolButton({ label, icon, onClick, active = false, children }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} className={`grid h-8 w-8 place-items-center rounded-md text-[15px] transition hover:bg-panel-2 hover:text-ink ${active ? "text-brand" : "text-muted"}`}>
      {children || <Icon name={icon} size={14} />}
    </button>
  );
}

/**
 * m: decorated message · prev: the one above (to group runs) · inThread: shown in the thread panel
 * act: { react, reply, pin, remind, edit, del, openImage }
 */
export default function Message({ m, prev, meId, admin, people, inThread = false, highlight = false, act }) {
  const [tools, setTools] = useState(false);
  const [menu, setMenu] = useState(""); // "react" | "remind" | "more"
  const own = m.author_id === meId;
  const deleted = Boolean(m.deleted_at);
  const sameRun = prev && !prev.deleted_at && prev.author_id === m.author_id && dayKey(prev.created_at) === dayKey(m.created_at) && new Date(m.created_at) - new Date(prev.created_at) < 5 * 60000 && !prev.reply_count;
  const close = () => (setMenu(""), setTools(false));

  return (
    <div
      id={`msg-${m.id}`}
      onMouseLeave={() => (setTools(false), setMenu(""))}
      onMouseEnter={() => setTools(true)}
      onClick={(e) => {
        // phones: tap a message to show its tools
        if (window.matchMedia("(hover: none)").matches && !e.target.closest("a, button, video")) setTools((t) => !t);
      }}
      className={`group relative flex gap-3 rounded-lg px-2 transition ${sameRun ? "py-0.5" : "mt-2 pt-1.5 pb-0.5"} ${highlight ? "bg-amber-400/10 ring-1 ring-amber-400/40" : m.mentions?.includes(meId) ? "bg-amber-400/[0.06]" : "hover:bg-panel-2/50"}`}
    >
      <div className="w-9 shrink-0">
        {sameRun ? (
          <span className="mt-1 hidden text-[10px] text-faint group-hover:block">{timeFmt.format(new Date(m.created_at))}</span>
        ) : (
          <Avatar name={m.author} size={36} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {!sameRun && (
          <div className="flex items-baseline gap-2">
            <span className="truncate text-[14px] font-semibold">{m.author}</span>
            <span className="shrink-0 text-[11px] text-faint">{timeFmt.format(new Date(m.created_at))}</span>
            {m.pinned && (
              <span className="flex shrink-0 items-center gap-0.5 text-[10.5px] font-medium text-amber-400">
                <Icon name="pin" size={10} /> Pinned
              </span>
            )}
          </div>
        )}
        {deleted ? (
          <p className="text-[13.5px] italic text-faint">This message was deleted.</p>
        ) : (
          <>
            {m.body && (
              <div className="whitespace-pre-wrap break-words text-[14.5px] leading-relaxed text-ink/90">
                <RichText text={m.body} people={people} meId={meId} />
                {m.edited_at && <span className="ml-1 text-[11px] text-faint">(edited)</span>}
              </div>
            )}
            {m.kind === "task" && <TaskCard task={m.task} />}
            {(m.attachments || []).length > 0 && (
              <div className="mt-1 max-w-sm">
                <Attachments files={m.attachments} onOpen={act.openImage} />
              </div>
            )}
          </>
        )}
        {sameRun && m.pinned && !deleted && (
          <span className="flex items-center gap-0.5 text-[10.5px] font-medium text-amber-400">
            <Icon name="pin" size={10} /> Pinned
          </span>
        )}
        {m.remind_at && !deleted && (
          <span className="mt-0.5 flex items-center gap-1 text-[11px] text-sky-400">
            <Icon name="clock" size={11} /> Reminder {shortTime(m.remind_at)}
          </span>
        )}

        {(m.reactions || []).length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {m.reactions.map((r) => (
              <button
                key={r.emoji}
                type="button"
                onClick={() => act.react(m, r.emoji)}
                title={r.names.join(", ")}
                className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12.5px] transition ${r.mine ? "border-brand/60 bg-brand/12" : "border-line bg-panel-2/60 hover:border-brand/40"}`}
              >
                <span>{r.emoji}</span>
                <span className="tabular-nums text-[11.5px] text-muted">{r.count}</span>
              </button>
            ))}
          </div>
        )}

        {!inThread && m.reply_count > 0 && (
          <button type="button" onClick={() => act.reply(m)} className="mt-1 flex items-center gap-2 rounded-md py-1 pr-2 text-[12.5px] font-medium text-brand hover:bg-panel-2">
            <span className="flex -space-x-1.5">
              {(m.repliers || []).slice(0, 3).map((n) => (
                <span key={n} className="rounded-full ring-2 ring-panel">
                  <Avatar name={n} size={20} />
                </span>
              ))}
            </span>
            {m.reply_count} {m.reply_count === 1 ? "reply" : "replies"}
            {m.last_reply_at && <span className="font-normal text-faint">Last reply {timeFmt.format(new Date(m.last_reply_at))}</span>}
          </button>
        )}
      </div>

      {/* Toolbar */}
      {!deleted && tools && !String(m.id).startsWith("tmp-") && (
        <div className="absolute -top-3 right-2 z-10 flex items-center rounded-lg border border-line bg-panel p-0.5 shadow-lg">
          {REACTIONS.slice(0, 3).map((e) => (
            <ToolButton key={e} label={`React ${e}`} onClick={() => (act.react(m, e), close())}>
              {e}
            </ToolButton>
          ))}
          <ToolButton label="More reactions" icon="plus" active={menu === "react"} onClick={() => setMenu(menu === "react" ? "" : "react")} />
          {!inThread && <ToolButton label="Reply in thread" icon="chat" onClick={() => (act.reply(m), close())} />}
          <ToolButton label={m.pinned ? "Unpin" : "Pin to channel"} icon="pin" active={m.pinned} onClick={() => (act.pin(m), close())} />
          <ToolButton label="Remind me" icon="clock" active={menu === "remind"} onClick={() => setMenu(menu === "remind" ? "" : "remind")} />
          {(own || admin) && <ToolButton label="More" icon="menu" active={menu === "more"} onClick={() => setMenu(menu === "more" ? "" : "more")} />}

          {menu === "react" && (
            <div className="absolute right-0 top-9 flex gap-0.5 rounded-lg border border-line bg-panel p-1 shadow-xl">
              {REACTIONS.map((e) => (
                <button key={e} type="button" onClick={() => (act.react(m, e), close())} className="grid h-9 w-9 place-items-center rounded-md text-[18px] hover:bg-panel-2">
                  {e}
                </button>
              ))}
            </div>
          )}
          {menu === "remind" && (
            <div className="absolute right-0 top-9 w-48 rounded-lg border border-line bg-panel p-1 shadow-xl">
              <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-faint">Remind me</div>
              {remindTimes().map(([label, when]) => (
                <button key={label} type="button" onClick={() => (act.remind(m, when), close())} className="block w-full rounded-md px-2.5 py-1.5 text-left text-[13px] hover:bg-panel-2">
                  {label}
                </button>
              ))}
            </div>
          )}
          {menu === "more" && (
            <div className="absolute right-0 top-9 w-40 rounded-lg border border-line bg-panel p-1 shadow-xl">
              {own && m.kind !== "task" && (
                <button type="button" onClick={() => (act.edit(m), close())} className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] hover:bg-panel-2">
                  <Icon name="edit" size={13} /> Edit
                </button>
              )}
              <button type="button" onClick={() => (act.del(m), close())} className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] text-rose-400 hover:bg-panel-2">
                <Icon name="trash" size={13} /> Delete
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
