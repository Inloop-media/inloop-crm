"use client";
// A lead's project details. The sales head and admin / ops can write or change them, any length.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import Linkify from "@/components/Linkify";
import { saveLeadDetails } from "@/app/(crm)/actions";

export default function LeadDetails({ leadId, details = "", canEdit }) {
  const router = useRouter();
  const [text, setText] = useState(null); // null = reading
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const editing = text !== null;
  if (!details && !canEdit) return null;

  const close = () => {
    setText(null);
    setError("");
  };
  const save = (e) => {
    e.preventDefault();
    start(async () => {
      setError("");
      const r = await saveLeadDetails(leadId, text).catch(() => ({ ok: false, error: "Couldn't save — check your internet and try again." }));
      if (!r.ok) return setError(r.error);
      setText(null);
      router.refresh();
    });
  };

  return (
    <div className="tint-lavender rounded-2xl p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="text-xs font-medium text-ink/60">Project details</div>
        {canEdit && !editing && (
          <button type="button" onClick={() => setText(details)} className="btn-ghost btn-sm">
            <Icon name={details ? "edit" : "plus"} size={13} /> {details ? "Edit" : "Add details"}
          </button>
        )}
      </div>
      {editing ? (
        <form onSubmit={save} className="mt-3">
          <textarea
            aria-label="Project details"
            className="field resize-y bg-panel leading-relaxed"
            rows={Math.min(24, Math.max(8, text.split("\n").length + 1))}
            placeholder="What they need, timelines, anything they said on the call…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoFocus
          />
          {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" disabled={pending} onClick={close} className="btn-ghost btn-sm">
              Cancel
            </button>
            <button disabled={pending} className="btn-primary btn-sm">
              {pending ? "Saving…" : "Save details"}
            </button>
          </div>
        </form>
      ) : details ? (
        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">
          <Linkify text={details} />
        </p>
      ) : (
        <p className="mt-2 text-sm text-muted">Nothing written yet.</p>
      )}
    </div>
  );
}
