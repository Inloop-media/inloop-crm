"use client";
// One tap: move my task to In progress. It shows as started at once; if the server says no, the button comes back.
import { useOptimistic, useState, useTransition } from "react";
import Icon from "@/components/Icon";
import DoneNote from "@/components/DoneNote";
import { setTaskStatus } from "@/app/(crm)/tasks/actions";

export default function StartTask({ id, label = "Start" }) {
  const [, start] = useTransition();
  const [started, setStarted] = useOptimistic(false);
  const [error, setError] = useState("");
  if (started) return <DoneNote>In progress</DoneNote>;
  return (
    <button
      title={error || undefined}
      onClick={() =>
        start(async () => {
          setStarted(true);
          const res = await setTaskStatus(id, "in_progress").catch(() => ({ ok: false, error: "Couldn't save — check your internet and try again." }));
          // The action already sends back the updated page — no second reload needed
          setError(res.ok ? "" : res.error);
        })
      }
      className={`btn-ghost btn-sm ${error ? "!border-rose-400 text-rose-400" : ""}`}
    >
      <Icon name="arrow" size={13} /> {label}
    </button>
  );
}
