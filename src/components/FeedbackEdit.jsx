"use client";
// "What to change" on a task: admin, the CBOs and whoever sent it back can fix the note (Edit → Save).
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import Linkify from "@/components/Linkify";
import { editFeedback } from "@/app/(crm)/tasks/actions";

export default function FeedbackEdit({ taskId, text, canEdit }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(text);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      setError("");
      const r = await editFeedback(taskId, value);
      if (!r.ok) return setError(r.error);
      setEditing(false);
      router.refresh();
    });

  if (!editing)
    return (
      <>
        <p className="mt-2 whitespace-pre-wrap break-words text-[14.5px] leading-relaxed">
          <Linkify text={text} />
        </p>
        {canEdit && (
          <button onClick={() => (setValue(text), setEditing(true))} className="btn-ghost btn-sm mt-3">
            <Icon name="edit" size={13} /> Edit
          </button>
        )}
      </>
    );
  return (
    <div className="mt-2">
      <textarea value={value} onChange={(e) => setValue(e.target.value)} rows={Math.min(24, Math.max(6, value.split("\n").length + 1))} className="field w-full text-[14px] leading-relaxed" autoFocus />
      {error && <p className="mt-2 text-[13px] text-rose-400">{error}</p>}
      <div className="mt-2 flex gap-2">
        <button onClick={save} disabled={pending} className="btn-primary btn-sm">
          <Icon name="check" size={13} /> {pending ? "Saving…" : "Save"}
        </button>
        <button onClick={() => setEditing(false)} disabled={pending} className="btn-ghost btn-sm">
          Cancel
        </button>
      </div>
      <p className="mt-2 text-[11.5px] text-muted">The person working on it gets a notification that the note changed.</p>
    </div>
  );
}
