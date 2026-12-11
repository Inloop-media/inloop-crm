"use client";
// Bots → Real estate leads: "Check now", one card per new RERA project, and recent checks.
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { checkReraNow, makeReraLead, setReraSkipped } from "@/app/(crm)/bots/real-estate/actions";

const date = (iso) => (iso ? new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }) : "");
const when = (iso) => (iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

export function ReraCheckButton({ running }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => !document.hidden && router.refresh(), 30000);
    return () => clearInterval(t);
  }, [running, router]);
  return (
    <span className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending || running}
        onClick={() =>
          start(async () => {
            setError("");
            const r = await checkReraNow().catch((e) => ({ ok: false, error: e.message }));
            if (!r.ok) setError(r.error);
            router.refresh();
          })
        }
        className="btn-primary btn-sm"
      >
        <Icon name={running ? "clock" : "refresh"} size={13} /> {running ? "Checking RERA…" : pending ? "Starting…" : "Check now"}
      </button>
      {error && <span className="max-w-[280px] text-right text-[11.5px] text-rose-400">{error}</span>}
    </span>
  );
}

export function ReraCard({ p, canLead }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const x = p.extra || {};
  const act = (fn, after) =>
    start(async () => {
      setError("");
      const r = await fn().catch((e) => ({ ok: false, error: e.message }));
      if (!r.ok) return setError(r.error);
      after ? after(r) : router.refresh();
    });
  return (
    <li className="card rise p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[15px] font-medium">{x.project || p.headline}</div>
          <div className="text-[12.5px] text-muted">
            {p.name}
            <span className="text-faint"> · {[p.location, x.type, x.units ? `${x.units} units` : ""].filter(Boolean).join(" · ")}</span>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11.5px] font-medium text-emerald-600 dark:text-emerald-400">
          {p.posted_at ? `Registered ${date(p.posted_at)}` : "New on RERA"}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[12.5px]">
        {p.phone ? (
          <a href={`tel:${p.phone}`} className="flex items-center gap-1.5 hover:text-brand">
            <Icon name="phone" size={12} /> {p.phone}
          </a>
        ) : (
          <span className="text-faint">No phone on RERA</span>
        )}
        {x.phone2 && (
          <a href={`tel:${x.phone2}`} className="flex items-center gap-1.5 text-muted hover:text-brand">
            <Icon name="phone" size={12} /> {x.phone2}
          </a>
        )}
        {p.email && (
          <a href={`mailto:${p.email}`} className="flex items-center gap-1.5 hover:text-brand">
            <Icon name="mail" size={12} /> {p.email}
          </a>
        )}
        {x.website && (
          <a href={/^https?:/.test(x.website) ? x.website : `https://${x.website}`} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-muted hover:text-brand">
            <Icon name="link" size={12} /> {x.website.replace(/^https?:\/\//, "")}
          </a>
        )}
        {x.completion && <span className="text-muted">Completion {x.completion}</span>}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {p.status === "lead" ? (
          <a href={`/leads/${p.lead_id}`} className="btn-ghost btn-sm">
            <Icon name="check" size={12} /> Open lead
          </a>
        ) : (
          <>
            {canLead && (
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  act(
                    () => makeReraLead(p.id),
                    (r) => router.push(`/leads/${r.leadId}`),
                  )
                }
                className="btn-primary btn-sm"
              >
                <Icon name="plus" size={12} /> Make lead
              </button>
            )}
            <button type="button" disabled={pending} onClick={() => act(() => setReraSkipped(p.id, p.status !== "skipped"))} className="btn-ghost btn-sm">
              {p.status === "skipped" ? "Bring back" : "Skip"}
            </button>
          </>
        )}
        <a href={p.profile_url} target="_blank" rel="noreferrer" className="ml-auto flex items-center gap-1 text-[12px] text-muted hover:text-ink">
          Open on RERA <Icon name="external" size={11} />
        </a>
      </div>
      {error && <p className="mt-2 text-[12px] text-rose-400">{error}</p>}
    </li>
  );
}

export function ReraRuns({ runs }) {
  if (!runs.length) return null;
  return (
    <section className="card rise p-5">
      <h2 className="text-[15px] font-medium">Recent checks</h2>
      <ul className="mt-2">
        {runs.map((r) => (
          <li key={r.id} className="flex items-center gap-3 border-b border-line py-2.5 text-[12.5px] last:border-0">
            <span className={`h-2 w-2 shrink-0 rounded-full ${r.status === "running" ? "animate-pulse bg-amber-400" : r.status === "done" ? "bg-emerald-500" : "bg-rose-500"}`} />
            <span className="min-w-0 flex-1">
              <span className="block">
                {when(r.created_at)}
                <span className="text-faint"> · {r.auto ? "auto" : r.by?.name?.split(" ")[0] || "—"}</span>
              </span>
              <span className="block truncate text-[11.5px] text-muted" title={r.error || ""}>
                {r.status === "running" ? "Checking…" : r.status === "failed" ? r.error || "Failed" : `${r.found} recent projects · ${r.added} new${r.error ? ` · ${r.error}` : ""}`}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
