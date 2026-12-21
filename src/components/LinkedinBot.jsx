"use client";
// Lead bots (LinkedIn, Reddit): run the search, the settings, recent searches, and one card per person found.
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { Avatar } from "@/components/ui";
import { makeLeadFromProspect, refreshBots, runBotNow, saveBotConfig, setProspectSkipped } from "@/app/(crm)/bots/linkedin/actions";

const when = (iso) => (iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");
function ago(iso) {
  if (!iso) return "";
  const m = Math.max(1, Math.round((new Date().getTime() - new Date(iso).getTime()) / 60000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d}d ago` : when(iso);
}

/** "Run now" — and while a search runs, keep checking for its results. */
export function LinkedinRunButton({ running, bot = "linkedin" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      await refreshBots(bot).catch(() => {});
      router.refresh();
    }, 30000);
    return () => clearInterval(t);
  }, [running, router, bot]);
  return (
    <span className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending || running}
        onClick={() =>
          start(async () => {
            setError("");
            const r = await runBotNow(bot).catch((e) => ({ ok: false, error: e.message }));
            if (!r.ok) setError(r.error);
            router.refresh();
          })
        }
        className="btn-primary btn-sm"
      >
        <Icon name={running ? "clock" : "sparkle"} size={13} /> {running ? "Searching…" : pending ? "Starting…" : "Run now"}
      </button>
      {error && <span className="max-w-[280px] text-right text-[11.5px] text-rose-400">{error}</span>}
    </span>
  );
}

export function ProspectCard({ p, canLead, canOpenLeads = true }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const act = (fn, after) =>
    start(async () => {
      setError("");
      const r = await fn().catch((e) => ({ ok: false, error: e.message }));
      if (!r.ok) return setError(r.error);
      after ? after(r) : router.refresh();
    });
  const long = (p.post_text || "").length > 280;
  return (
    <li className="card rise p-4">
      <div className="flex items-start gap-3">
        <Avatar name={p.name || "?"} size={36} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <a href={p.profile_url} target="_blank" rel="noreferrer" className="truncate text-[14px] font-medium hover:text-brand">
              {p.name || "LinkedIn member"}
            </a>
            <span className="text-[11.5px] text-faint">{ago(p.posted_at)}</span>
          </div>
          {p.headline && <p className="truncate text-[12px] text-muted">{p.headline}</p>}
        </div>
      </div>
      <p className={`mt-3 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ink/90 ${open ? "" : "line-clamp-4"}`}>{p.post_text}</p>
      {long && (
        <button type="button" onClick={() => setOpen(!open)} className="mt-1 text-[12px] text-muted hover:text-ink">
          {open ? "Show less" : "Read more"}
        </button>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {p.status === "lead" ? (
          canOpenLeads ? (
            <a href={`/leads/${p.lead_id}`} className="btn-ghost btn-sm">
              <Icon name="check" size={12} /> Open lead
            </a>
          ) : (
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-emerald-500">
              <Icon name="check" size={12} /> Added to Leads — the sales head takes it from here
            </span>
          )
        ) : (
          <>
            {canLead && (
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  act(
                    () => makeLeadFromProspect(p.id),
                    (r) => (canOpenLeads ? router.push(`/leads/${r.leadId}`) : router.refresh()),
                  )
                }
                className="btn-primary btn-sm"
              >
                <Icon name="plus" size={12} /> Make lead
              </button>
            )}
            <button type="button" disabled={pending} onClick={() => act(() => setProspectSkipped(p.id, p.status !== "skipped"))} className="btn-ghost btn-sm">
              {p.status === "skipped" ? "Bring back" : "Skip"}
            </button>
          </>
        )}
        <a href={p.post_url} target="_blank" rel="noreferrer" className="ml-auto flex items-center gap-1 text-[12px] text-muted hover:text-ink">
          {p.bot === "meta" ? "See their ads" : "Open post"} <Icon name="external" size={11} />
        </a>
      </div>
      {error && <p className="mt-2 text-[12px] text-rose-400">{error}</p>}
    </li>
  );
}

export function LinkedinSettings({ cfg, since, perRun, bot = "linkedin", price = 0.002, runsPerDay = [1, 2, 3] }) {
  const router = useRouter();
  const [f, setF] = useState({ ...cfg, keywords: cfg.keywords.join("\n") });
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  return (
    <form
      className="card rise flex flex-col gap-3 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveBotConfig(bot, f).catch((er) => ({ ok: false, error: er.message }));
          setMsg(r.ok ? "Saved ✓" : r.error);
          if (r.ok) router.refresh();
        });
      }}
    >
      <h2 className="text-[15px] font-medium">What to search</h2>
      <label className="flex flex-col gap-1 text-[12px] text-muted">
        Keywords — one per line
        <textarea data-plain-paste rows={6} className="field resize-y text-[13px]" value={f.keywords} onChange={set("keywords")} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-[12px] text-muted">
          {bot === "meta" ? "Ads per keyword" : "Posts per keyword"}
          <input type="number" min={1} max={100} className="field" value={f.maxPosts} onChange={set("maxPosts")} />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-muted">
          {bot === "meta" ? "Ads started in" : "How old"}
          <select className="field" value={f.since} onChange={set("since")}>
            {since.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1 text-[12px] text-muted">
        Most one search may spend (USD)
        <input type="number" min={0.05} max={5} step={0.05} className="field" value={f.cap} onChange={set("cap")} />
      </label>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={f.auto} onChange={set("auto")} /> Run by itself
        </label>
        {f.auto && (
          <select className="field !w-auto !py-1 text-[12.5px]" value={f.runsPerDay || 1} onChange={set("runsPerDay")}>
            {runsPerDay.map((n) => (
              <option key={n} value={n}>
                {n === 1 ? "once a day" : n === 2 ? "twice a day" : `${n} times a day`}
              </option>
            ))}
          </select>
        )}
      </div>
      <p className="text-[11.5px] text-faint">
        Up to ~${perRun} a search (${price} a{bot === "meta" ? "n ad + $0.0075 a keyword" : " post"}). Apify&apos;s free plan gives $5 a month
        {f.auto ? ` — at this schedule that's ~$${(perRun * (Number(f.runsPerDay) || 1) * 30).toFixed(2)} a month for this bot` : ""}. New posts show up as soon as a search ends.
      </p>
      <div className="flex items-center gap-3">
        <button disabled={pending} className="btn-primary btn-sm">
          {pending ? "Saving…" : "Save"}
        </button>
        {msg && <span className={`text-[12px] ${msg.startsWith("Saved") ? "text-emerald-500" : "text-rose-400"}`}>{msg}</span>}
      </div>
    </form>
  );
}

export function LinkedinRuns({ runs }) {
  if (!runs.length) return null;
  return (
    <section className="card rise p-5">
      <h2 className="text-[15px] font-medium">Recent searches</h2>
      <ul className="mt-2">
        {runs.map((r) => (
          <li key={r.id} className="flex items-center gap-3 border-b border-line py-2.5 text-[12.5px] last:border-0">
            <span className={`h-2 w-2 shrink-0 rounded-full ${r.status === "running" ? "animate-pulse bg-amber-400" : r.status === "done" ? "bg-emerald-500" : "bg-rose-500"}`} />
            <span className="min-w-0 flex-1">
              <span className="block">
                {when(r.created_at)}
                <span className="text-faint"> · {r.auto ? "daily" : r.by?.name?.split(" ")[0] || "—"}</span>
              </span>
              <span className={`block text-[11.5px] text-muted ${r.status === "failed" ? "break-words" : "truncate"}`}>
                {r.status === "running" ? "Searching…" : r.status === "failed" ? r.error || "Failed" : `${r.found} posts read · ${r.added} new people`}
              </span>
            </span>
            {r.status !== "running" && <span className="shrink-0 tabular-nums text-faint">${Number(r.cost_usd).toFixed(2)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
