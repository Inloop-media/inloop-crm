"use client";
// "You have been clocked out": shows over whatever page is open, the moment the server says so, until answered.
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { clockIn } from "@/app/(crm)/activity/actions";
import { IDLE_MINUTES } from "@/lib/activityRules";
import { onLive } from "@/components/LiveRefresh";

const KEY = "loop-idle-seen";
const seenBefore = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export default function IdlePopup({ meId, idle, since }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  const [seen, setSeen] = useState(undefined); // undefined until this browser's memory is read

  useEffect(() => {
    const t = setTimeout(() => setSeen(seenBefore()), 0);
    // The ping names the person; coming back to a tab that was hidden catches one that was missed
    const off = onLive(["clock"], (d) => d.to?.includes(meId) && router.refresh());
    let hiddenAt = 0;
    const onVisible = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (since && hiddenAt && Date.now() - hiddenAt > IDLE_MINUTES * 60e3) router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(t);
      off();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [meId, since, router]);

  if (!idle || seen === undefined || seen === idle.id) return null;
  const close = () => {
    try {
      localStorage.setItem(KEY, idle.id);
    } catch {}
    setSeen(idle.id);
  };
  const back = () =>
    start(async () => {
      setError("");
      const r = await clockIn().catch(() => null);
      if (!r?.ok) return setError(r?.error || "No connection. Try again.");
      close();
    });
  return (
    <div className="fixed inset-0 z-[95] grid place-items-center bg-[rgb(12_11_18/0.55)] p-4 backdrop-blur-sm" role="alertdialog" aria-modal="true" aria-label="You have been clocked out">
      <div className="w-full max-w-md overflow-hidden rounded-[28px] bg-panel shadow-[0_40px_80px_-30px_rgb(0_0_0/0.6)]">
        <div className="card-coral rounded-b-none p-5">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-white/15">
            <Icon name="clock" size={15} />
          </span>
          <h2 className="mt-4 text-[24px] font-normal leading-tight tracking-[-0.02em]">You have been clocked out</h2>
        </div>
        <div className="p-5">
          <p className="text-[14.5px] leading-relaxed">
            Your computer was idle for {IDLE_MINUTES} minutes, so counting stopped at {new Date(idle.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}. Please clock in again.
          </p>
          {error && <p className="mt-3 text-[13px] text-rose-400">{error}</p>}
          <div className="mt-5 flex items-center justify-end gap-2">
            <button type="button" onClick={close} disabled={busy} className="btn-ghost btn-sm">
              Not now
            </button>
            <button type="button" autoFocus onClick={back} disabled={busy} className="btn-primary">
              {busy ? "One moment…" : "Clock in"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
