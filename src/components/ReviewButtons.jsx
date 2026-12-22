"use client";
// Review a task right from the list. What shows depends on who's looking (rights, see reviewRights):
//   the COO: Approve (it goes to the CBO) or Send back · the CBO: Share with client or Send back
import { useOptimistic, useState, useTransition } from "react";
import Icon from "@/components/Icon";
import DoneNote from "@/components/DoneNote";
import { reviewTask } from "@/app/(crm)/tasks/actions";
import { canFinish } from "@/lib/permissions";

// Shown as soon as it's tapped, while it saves (if it fails, the buttons and the note come back)
const SAID = { share_client: "Shared with client", ready: "Approved — sent to the CBO", approve: "Approved", send_back: "Sent back", reassign: "Sent back to fix" };

export default function ReviewButtons({ task, rights }) {
  const [pending, start] = useTransition();
  const [said, setSaid] = useOptimistic("");
  const [error, setError] = useState("");
  const [note, setNote] = useState(null); // null = closed
  const clientAsked = task.status === "client_rejected";
  const go = (action, feedback) =>
    start(async () => {
      setSaid(SAID[action]);
      const res = await reviewTask(task.id, action, { feedback }).catch(() => ({ ok: false, error: "Couldn't save — check your internet and try again." }));
      if (!res.ok) return setError(res.error);
      setError("");
      setNote(null);
    });

  if (said) return <DoneNote>{said}</DoneNote>;

  if (note !== null)
    return (
      <form
        className="flex w-full flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          go(clientAsked ? "reassign" : "send_back", note);
        }}
      >
        <textarea autoFocus rows={2} className="field resize-y text-sm" placeholder={`What should ${task.assignee?.name.split(" ")[0] || "they"} change?`} value={note} onChange={(e) => setNote(e.target.value)} required={!clientAsked} />
        {error && <p className="text-xs text-rose-400">{error}</p>}
        <div className="flex gap-2">
          <button disabled={pending} className="btn-primary btn-sm">
            {pending ? "Sending…" : "Send back"}
          </button>
          <button type="button" onClick={() => setNote(null)} className="btn-ghost btn-sm">
            Cancel
          </button>
        </div>
      </form>
    );

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-2 sm:flex-nowrap [&>button]:whitespace-nowrap">
        {clientAsked ? (
          <button disabled={pending} onClick={() => setNote(task.feedback || "")} className="btn-primary btn-sm">
            <Icon name="refresh" size={13} /> Send to {task.assignee?.name.split(" ")[0] || "team"} to fix
          </button>
        ) : (
          <>
            {rights.cbo || task.status === "ready" ? (
              <button disabled={pending} onClick={() => go("share_client")} className="btn-primary btn-sm">
                <Icon name="arrow" size={13} /> Share with client
              </button>
            ) : (
              <button disabled={pending} onClick={() => go(task.kind === "shoot" ? "approve" : "ready")} className="btn-primary btn-sm">
                <Icon name="check" size={13} /> {task.kind === "shoot" ? "Approve" : "Approve — send to CBO"}
              </button>
            )}
            {task.status === "completed" && canFinish(rights, task) && (rights.cbo || task.kind !== "shoot") && (
              <button disabled={pending} onClick={() => go("approve")} title="Internal work that doesn't go to a client" className="btn-ghost btn-sm">
                <Icon name="check" size={13} /> No client needed
              </button>
            )}
            <button disabled={pending} onClick={() => setNote("")} className="btn-ghost btn-sm">
              <Icon name="back" size={13} /> Send back
            </button>
          </>
        )}
      </div>
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </div>
  );
}
