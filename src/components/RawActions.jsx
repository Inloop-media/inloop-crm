"use client";
// On a task's "Raw from Production" card: ask Production for an update (it goes to them, not to the person
// doing the task) or, once they've uploaded, ask for a re-shoot with what to change.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { askReshoot, askUpdate } from "@/app/(crm)/tasks/actions";
import { RevisionDue } from "@/components/TaskForms";

const first = (n) => String(n || "").split(" ")[0];

export default function RawActions({ raw, ready }) {
  const router = useRouter();
  const [mode, setMode] = useState(""); // "" | "ask" | "reshoot"
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const who = first(raw.assignee?.name) || "Production";

  const send = (e) => {
    e.preventDefault();
    setError("");
    start(async () => {
      const r = await (mode === "reshoot" ? askReshoot(raw.id, text, due) : askUpdate(raw.id, raw.assignee_id, text)).catch(() => ({ ok: false, error: "Couldn't send — check your internet and try again." }));
      if (!r.ok) return setError(r.error);
      setMode("");
      setText("");
      setDue("");
      router.refresh();
    });
  };

  if (!mode)
    return (
      <div className="mt-3 flex flex-wrap gap-2">
        {raw.status !== "done" && (
          <button type="button" onClick={() => setMode("ask")} className="btn-ghost btn-sm">
            <Icon name="chat" size={12} /> Ask {who} for an update
          </button>
        )}
        {ready && (
          <button type="button" onClick={() => setMode("reshoot")} className="btn-ghost btn-sm">
            <Icon name="refresh" size={12} /> Ask for a re-shoot
          </button>
        )}
      </div>
    );

  return (
    <form onSubmit={send} className="mt-3 flex flex-col gap-2 rounded-xl bg-panel p-3">
      <label className="text-[12px] font-medium">{mode === "reshoot" ? `What should ${who} shoot again?` : `What do you want to know from ${who}?`}</label>
      <textarea
        className="field resize-y text-[13px]"
        rows={3}
        maxLength={mode === "reshoot" ? 4000 : 1000}
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={mode === "reshoot" ? "e.g. The product is out of focus in clips 2 and 3 — shoot them again in daylight" : "e.g. When will the footage be uploaded?"}
      />
      {mode === "reshoot" && <RevisionDue value={due} onChange={setDue} current={raw.due_at} />}
      {error && <p className="text-[12px] text-rose-400">{error}</p>}
      <div className="flex gap-2">
        <button disabled={pending || text.trim().length < 3} className="btn-primary btn-sm">
          {pending ? "Sending…" : mode === "reshoot" ? `Send back to ${who}` : `Ask ${who}`}
        </button>
        <button type="button" onClick={() => setMode("")} className="btn-ghost btn-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}
