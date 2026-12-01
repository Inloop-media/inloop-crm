"use client";
// Notes on a calendar post: important points, extra instructions, references, links. Tucked behind
// "Add notes" (like the brief in New task) until there are some. Whoever can't write just reads them.
import { useState } from "react";
import Icon from "@/components/Icon";
import Linkify from "@/components/Linkify";

/** `onSave` — given for a saved post: shows "Save notes" once they changed. */
export default function NotesBox({ value, saved = "", onChange, onSave, canWrite, hasTask, pending }) {
  const [open, setOpen] = useState(Boolean(value));
  const changed = value.trim() !== saved.trim();

  if (!canWrite)
    return saved ? (
      <section className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.07] p-4">
        <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
          <Icon name="brief" size={13} /> Notes
        </h3>
        <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed">
          <Linkify text={saved} />
        </p>
      </section>
    ) : null;

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-1.5 self-start text-[13px] text-muted hover:text-ink">
        <Icon name="plus" size={13} /> Add notes (instructions, references, links)
      </button>
    );

  return (
    <section className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.07] p-4">
      <label htmlFor="cal-notes" className="mb-2 flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
        <Icon name="brief" size={13} /> Notes
      </label>
      <textarea
        id="cal-notes"
        className="field resize-y"
        rows={4}
        maxLength={4000}
        placeholder="Important points, extra instructions, references, links…"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoFocus={!value}
      />
      <div className="mt-2 flex items-center gap-3">
        <p className="flex-1 text-[11px] text-muted">{hasTask ? "The person doing it sees these on the task and is told when they change." : "Whoever gets this post sees these on the task."}</p>
        {onSave && changed && (
          <button type="button" disabled={pending} onClick={onSave} className="btn-primary btn-sm shrink-0">
            {pending ? "Saving…" : "Save notes"}
          </button>
        )}
      </div>
    </section>
  );
}
