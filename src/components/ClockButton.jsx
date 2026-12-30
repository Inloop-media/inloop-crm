"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { clockIn, clockOut } from "@/app/(crm)/activity/actions";

/** Top bar, for people in the Work activity trial: press when work starts, press again when it ends. */
export default function ClockButton({ since, until, onBreak }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  // Left open past its limit: it has stopped by itself, so show that
  useEffect(() => {
    if (!until) return;
    const t = setTimeout(() => router.refresh(), Math.max(1000, Date.parse(until) - Date.now() + 1000));
    return () => clearTimeout(t);
  }, [until, router]);
  const press = () =>
    start(async () => {
      setError("");
      const r = await (since ? clockOut() : clockIn()).catch(() => null);
      if (!r?.ok) setError(r?.error || "No connection. Try again.");
    });
  return (
    <div className="relative flex items-center gap-2.5">
      {since && (
        <span className="hidden items-center gap-1.5 whitespace-nowrap text-[12px] text-muted sm:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          In since {new Date(since).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}
        </span>
      )}
      {onBreak && (
        <span className="hidden items-center gap-1.5 whitespace-nowrap text-[12px] text-muted sm:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
          {onBreak.label} since {new Date(onBreak.since).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}
        </span>
      )}
      <button type="button" disabled={busy} onClick={press} className={`${since ? "btn-ghost" : "btn-brand"} btn-sm`}>
        {busy ? "One moment…" : since ? "Clock out" : onBreak ? "End break" : "Clock in"}
      </button>
      {error && (
        <p role="alert" className="pop absolute right-0 top-11 z-40 w-56 p-3 text-[12px] text-rose-400">
          {error}
        </p>
      )}
    </div>
  );
}
