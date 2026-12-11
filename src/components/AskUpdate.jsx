"use client";
// Asking for an update on a task (admin, CBOs) and answering it.
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import Linkify from "@/components/Linkify";
import { askUpdate, replyUpdate } from "@/app/(crm)/tasks/actions";
import { ago } from "@/lib/format";

const first = (n) => String(n || "").split(" ")[0];
/** One-tap questions for where the task stands. */
function questions(status, late) {
  if (status === "on_hold") return ["Why is it still on hold?", "When will you start again?"];
  if (["completed", "client_rejected"].includes(status)) return ["Why isn't it checked yet?", "When will you check it?"];
  if (["ready", "sent_to_client"].includes(status)) return ["Has it gone to the client?", "What did the client say?"];
  return [...(status === "in_progress" ? ["How far along is it?"] : ["Why hasn't it started yet?"]), ...(late ? ["Why is it late?"] : []), "When will it be done?", "Is anything blocking you?"];
}

function useSend() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const send = (fn, done) =>
    start(async () => {
      setError("");
      const r = await fn().catch(() => ({ ok: false, error: "Couldn't send — check your internet and try again." }));
      if (!r.ok) return setError(r.error);
      done?.();
      router.refresh();
    });
  return { pending, error, send };
}

/** Asker: "Ask for an update" on a task, and what was asked so far. */
export function AskPanel({ taskId, status, late, targets, asks }) {
  const { pending, error, send } = useSend();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(targets[0]?.id || "");
  const [text, setText] = useState("");
  const person = targets.find((t) => t.id === to) || targets[0];
  const recent = asks.slice(0, 3);
  if (!targets.length && !recent.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {recent.map((a) => (
        <div key={a.id} className="rounded-xl bg-panel-2 px-3 py-2.5 text-[12.5px]">
          <p className="text-muted">
            {first(a.by)} asked {first(a.to_name)} · {ago(a.at)}
          </p>
          <p className="mt-0.5 whitespace-pre-wrap break-words">{a.text}</p>
          {a.reply ? (
            <p className="mt-1.5 whitespace-pre-wrap break-words border-l-2 border-emerald-500 pl-2">
              <span className="text-emerald-500">{first(a.to_name)}:</span> <Linkify text={a.reply.text} />
            </p>
          ) : (
            <p className="mt-1 text-amber-500">No reply yet</p>
          )}
        </div>
      ))}
      {!targets.length ? null : !open ? (
        <button type="button" onClick={() => setOpen(true)} className="btn-ghost w-full justify-center">
          <Icon name="chat" size={14} /> Ask for an update
        </button>
      ) : (
        <form
          className="flex flex-col gap-2 rounded-2xl bg-panel-2 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            send(
              () => askUpdate(person.taskId || taskId, person.id, text),
              () => {
                setOpen(false);
                setText("");
              },
            );
          }}
        >
          {targets.length > 1 ? (
            <select className="field bg-panel text-[13px]" aria-label="Who to ask" value={person.id} onChange={(e) => setTo(e.target.value)}>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} — {t.role}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-[12px] text-muted">To {person.name}</p>
          )}
          <label className="flex flex-col gap-1 text-[12px] font-medium">
            Your message
            <textarea className="field resize-y bg-panel text-[13px] font-normal" rows={3} maxLength={1000} placeholder="Write what you want to know…" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          </label>
          <p className="text-[11.5px] text-muted">Or tap to add a question:</p>
          <div className="flex flex-wrap gap-1.5">
            {questions(status, late).map((q) => {
              const on = text.includes(q);
              // Tapping adds it to what's already written (and takes it out again)
              const tap = () => setText(on ? text.replace(q, "").replace(/\n{2,}/g, "\n").trim() : [text.trim(), q].filter(Boolean).join("\n"));
              return (
                <button
                  key={q}
                  type="button"
                  aria-pressed={on}
                  onClick={tap}
                  className={`rounded-full px-2.5 py-1 text-[12px] transition ${on ? "bg-brand/15 text-ink shadow-[inset_0_0_0_1.5px_var(--color-brand)]" : "bg-panel text-muted hover:text-ink"}`}
                >
                  {q}
                </button>
              );
            })}
          </div>
          {error && <p className="text-xs text-rose-400">{error}</p>}
          <div className="flex gap-2">
            <button disabled={pending || text.trim().length < 3} className="btn-primary btn-sm">
              {pending ? "Asking…" : `Ask ${first(person.name)}`}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="btn-ghost btn-sm">
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/** The person asked: the question and a box to answer it. `title` links to the task (on the home). */
export function ReplyBox({ taskId, ask, title = "", sub = "" }) {
  const { pending, error, send } = useSend();
  const [text, setText] = useState("");
  return (
    <form
      className="flex flex-col gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/[0.08] p-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        send(
          () => replyUpdate(taskId, text),
          () => setText(""),
        );
      }}
    >
      {title && (
        <Link href={`/tasks/${taskId}`} className="hover:text-brand">
          <span className="block truncate text-[13px] font-medium">{title}</span>
          {sub && <span className="block truncate text-[11.5px] text-muted">{sub}</span>}
        </Link>
      )}
      <p className="text-[12px] text-amber-600 dark:text-amber-400">
        {first(ask.by)} wants an update · {ago(ask.at)}
      </p>
      <p className="whitespace-pre-wrap break-words text-[14px] font-medium">{ask.text}</p>
      <textarea
        className="field resize-y bg-panel text-[13px]"
        rows={2}
        maxLength={2000}
        aria-label="Your reply"
        placeholder="Write your reply…"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {error && <p className="text-xs text-rose-400">{error}</p>}
      <button disabled={pending || !text.trim()} className="btn-primary btn-sm self-start">
        {pending ? "Sending…" : "Send reply"}
      </button>
    </form>
  );
}
