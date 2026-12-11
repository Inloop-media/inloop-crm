"use client";
// Bots tab → Proposal bot, on its own (no lead): brief + commercials + documents → the Mac worker builds the
// proposal deck with the same deck bot the leads use → the PDF shows up here to download (and as a notification).
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { createClient } from "@/lib/supabase/browser";
import { DOC_KINDS } from "@/lib/constants";
import { botUploadUrl, deleteBotRun, retryBotRun, reviseProposal, startProposal } from "@/app/(crm)/bots/actions";

const HINTS = {
  reference_links: "Content reference PDF (IG / Pinterest links)",
  creatives: "Sample creatives — images or a PDF",
  brand_strategy: "Strategy notes or document",
  brand_identity: "Logo, colours, fonts — PDF or images",
};
const EMPTY = { brand: "", client: "", service: "", budget: "", location: "", brief: "", details: "", commercials: "", crl_url: "" };
const when = (iso) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const mb = (n) => (n > 0 ? `${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB` : "");

function Slot({ kind, files, onAdd, onRemove, disabled }) {
  const input = useRef(null);
  return (
    <div className={`flex min-w-0 flex-col gap-2 rounded-2xl border border-dashed p-3.5 ${files.length ? "border-emerald-500/50 bg-emerald-500/5" : "border-line"}`}>
      <button type="button" disabled={disabled} onClick={() => input.current?.click()} className="flex min-w-0 items-center gap-3 text-left">
        <input
          ref={input}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            const list = [...(e.target.files || [])];
            e.target.value = "";
            if (list.length) onAdd(list);
          }}
        />
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${files.length ? "bg-emerald-500/15 text-emerald-500" : "bg-panel-2 text-muted"}`}>
          <Icon name={files.length ? "check" : "upload"} size={17} />
        </span>
        <span className="min-w-0">
          <span className="block text-[13.5px] font-medium">
            {kind.label} <span className="font-normal text-faint">· optional</span>
          </span>
          <span className="block truncate text-[12px] text-muted">{HINTS[kind.id] || kind.help} · click to add</span>
        </span>
      </button>
      {files.length > 0 && (
        <ul className="flex flex-col gap-1">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg bg-panel-2 px-2.5 py-1.5 text-[12px]">
              <Icon name="file" size={12} className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="shrink-0 text-faint">{mb(f.size)}</span>
              <button type="button" disabled={disabled} onClick={() => onRemove(i)} className="shrink-0 text-muted hover:text-rose-400" aria-label={`Remove ${f.name}`}>
                <Icon name="x" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Run({ run }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [feedback, setFeedback] = useState("");
  const act = async (fn, ...args) => {
    setBusy(true);
    const r = await fn(run.id, ...args);
    setBusy(false);
    if (!r.ok) return alert(r.error);
    setAsking(false);
    setFeedback("");
    router.refresh();
  };
  const v = run.revision || 1;
  const tone = { done: "text-emerald-500", failed: "text-rose-400", running: "text-amber-500", queued: "text-muted" }[run.status];
  const label = { done: `Ready · v${v}`, failed: "Failed", running: v > 1 ? `Making v${v}` : "Building", queued: v > 1 ? `v${v} waiting` : "Waiting" }[run.status];
  const input = run.input || {};
  return (
    <li className="flex flex-col gap-3 rounded-2xl border border-line p-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[14px] font-medium">{run.name}</span>
            <span className={`text-[11.5px] font-medium ${tone}`}>{label}</span>
          </div>
          {(input.client || input.service) && <div className="truncate text-[12px] text-muted">{[input.client, input.service].filter(Boolean).join(" · ")}</div>}
          {run.status === "running" && <div className="truncate text-[12px] text-ink/80">{run.progress || "Working…"}</div>}
          {run.status === "failed" && <div className="text-[12px] text-rose-400">{run.error}</div>}
          {run.stale && <div className="text-[12px] text-amber-500">Nobody has picked this up — start the CRM worker on the Mac (start-crm-worker.command).</div>}
          {run.feedback && run.status !== "done" && <div className="mt-0.5 line-clamp-2 text-[12px] text-muted">Changes asked: {run.feedback}</div>}
          <div className="mt-0.5 text-[11px] text-faint">
            {when(run.created_at)}
            {run.by?.name ? ` · ${run.by.name}` : ""}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {run.status === "done" &&
            (run.files || []).map((f) =>
              f.href ? (
                <a key={f.name} href={f.href} className="btn-primary btn-sm" title={f.name}>
                  <Icon name="download" size={12} /> Download PDF
                </a>
              ) : null
            )}
          {run.status === "done" && run.result_url && (
            <a href={run.result_url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
              Open <Icon name="external" size={12} />
            </a>
          )}
          {run.status === "done" && (
            <button type="button" disabled={busy} onClick={() => setAsking((x) => !x)} className="btn-ghost btn-sm">
              <Icon name="edit" size={12} /> Ask for changes
            </button>
          )}
          {run.status === "failed" && (
            <button type="button" disabled={busy} onClick={() => act(retryBotRun)} className="btn-primary btn-sm">
              <Icon name="refresh" size={12} /> Try again
            </button>
          )}
          {run.status !== "running" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => confirm(`Remove "${run.name}" and its files from this list?`) && act(deleteBotRun)}
              className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:text-rose-400"
              aria-label="Remove"
            >
              <Icon name="trash" size={14} />
            </button>
          )}
        </div>
      </div>
      {asking && (
        <div className="flex flex-col gap-2">
          <textarea
            className="field min-h-[90px]"
            maxLength={4000}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="What should change? e.g. Make the commercials slide simpler, add a slide on influencer marketing, use the darker logo"
            disabled={busy}
          />
          <div className="flex items-center gap-2">
            <button type="button" disabled={busy || !feedback.trim()} onClick={() => act(reviseProposal, feedback)} className="btn-primary btn-sm">
              {busy ? "Sending…" : `Make v${v + 1}`}
            </button>
            <button type="button" disabled={busy} onClick={() => setAsking(false)} className="btn-ghost btn-sm">
              Cancel
            </button>
            <span className="text-[11.5px] text-faint">The bot edits this deck with your notes — the rest stays the same.</span>
          </div>
        </div>
      )}
    </li>
  );
}

export default function ProposalBot({ runs, crlLinks = [] }) {
  const router = useRouter();
  const [f, setF] = useState(EMPTY);
  const [docs, setDocs] = useState(() => Object.fromEntries(DOC_KINDS.map((k) => [k.id, []])));
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const active = runs.some((r) => r.status === "queued" || r.status === "running");

  // While something is building, check every 30s too (in case a live ping is missed)
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => !document.hidden && router.refresh(), 30e3);
    return () => clearInterval(t);
  }, [active, router]);

  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  const add = (kind, list) => {
    setError("");
    const big = list.find((x) => x.size > 50 * 1024 * 1024);
    if (big) return setError(`${big.name} is over 50 MB.`);
    setDocs((d) => ({ ...d, [kind]: [...d[kind], ...list].slice(0, 15) }));
  };
  const remove = (kind, i) => setDocs((d) => ({ ...d, [kind]: d[kind].filter((_, j) => j !== i) }));

  const go = async () => {
    setError("");
    if (!f.brand.trim()) return setError("Write the brand name.");
    if (!f.brief.trim()) return setError("Write the brief — what the client wants.");
    if (!f.commercials.trim()) return setError("Write the commercials.");
    const uploaded = [];
    const all = DOC_KINDS.flatMap((k) => docs[k.id].map((file) => ({ kind: k.id, file })));
    for (const [i, { kind, file }] of all.entries()) {
      setStatus(`Uploading ${i + 1} of ${all.length}…`);
      const u = await botUploadUrl(file.name, file.size, "proposal");
      if (!u.ok) {
        setStatus("");
        return setError(u.error);
      }
      const { error: up } = await createClient()
        .storage.from("lead-docs")
        .uploadToSignedUrl(u.path, u.token, file, { contentType: file.type || "application/octet-stream" });
      if (up) {
        setStatus("");
        return setError(`${file.name} didn't upload: ${up.message}`);
      }
      uploaded.push({ kind, name: file.name, path: u.path });
    }
    setStatus("Starting the bot…");
    const r = await startProposal({ ...f, docs: uploaded });
    setStatus("");
    if (!r.ok) return setError(r.error);
    setF(EMPTY);
    setDocs(Object.fromEntries(DOC_KINDS.map((k) => [k.id, []])));
    router.refresh();
  };

  const busy = Boolean(status);
  return (
    <div className="flex flex-col gap-5">
      <section className="card rise flex flex-col gap-4 p-5">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand/15 text-brand">
            <Icon name="brief" size={19} />
          </span>
          <div className="min-w-0">
            <div className="text-[15px] font-medium">Proposal bot</div>
            <div className="text-[12.5px] text-muted">Write the brief and commercials, add what you have — it builds the proposal deck and gives you the PDF. Not linked to any lead.</div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] text-muted">Brand name *</span>
            <input className="field" maxLength={80} value={f.brand} onChange={set("brand")} placeholder="e.g. Barosi" disabled={busy} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] text-muted">Client name</span>
            <input className="field" maxLength={120} value={f.client} onChange={set("client")} placeholder="Who it's for, e.g. Rohit Mehra" disabled={busy} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] text-muted">Services</span>
            <input className="field" maxLength={300} value={f.service} onChange={set("service")} placeholder="e.g. Social media, Performance marketing" disabled={busy} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[12px] text-muted">Budget</span>
              <input className="field" maxLength={120} value={f.budget} onChange={set("budget")} placeholder="e.g. ₹1.5L / month" disabled={busy} />
            </label>
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[12px] text-muted">Location</span>
              <input className="field" maxLength={120} value={f.location} onChange={set("location")} placeholder="e.g. Delhi" disabled={busy} />
            </label>
          </div>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] text-muted">Brief *</span>
          <textarea className="field min-h-[110px]" maxLength={8000} value={f.brief} onChange={set("brief")} placeholder="What the client wants, their goals, audience, what they've tried so far" disabled={busy} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] text-muted">Project details</span>
          <textarea className="field min-h-[80px]" maxLength={8000} value={f.details} onChange={set("details")} placeholder="Anything else the deck should know — timelines, platforms, deliverables" disabled={busy} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] text-muted">Commercials *</span>
          <textarea className="field min-h-[80px]" maxLength={4000} value={f.commercials} onChange={set("commercials")} placeholder="e.g. Social media ₹80,000 / month · Performance ₹40,000 / month + 10% of ad spend · 3-month minimum" disabled={busy} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] text-muted">CRL link (optional)</span>
          <input className="field" maxLength={500} list="crl-links" value={f.crl_url} onChange={set("crl_url")} placeholder="https://… — or pick one the CRL bot made" disabled={busy} />
          <datalist id="crl-links">
            {crlLinks.map((c) => (
              <option key={c.url} value={c.url}>
                {c.name}
              </option>
            ))}
          </datalist>
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          {DOC_KINDS.map((k) => (
            <Slot key={k.id} kind={k} files={docs[k.id]} onAdd={(list) => add(k.id, list)} onRemove={(i) => remove(k.id, i)} disabled={busy} />
          ))}
        </div>

        {error && <p className="rounded-xl bg-rose-400/10 px-3 py-2 text-[12.5px] text-rose-400">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={go} disabled={busy || !f.brand.trim() || !f.brief.trim() || !f.commercials.trim()} className="btn-primary">
            {status || "Make the proposal"}
          </button>
          <span className="text-[12px] text-faint">Takes 20–45 minutes — runs on the Mac worker. Parts with no document behind them are left out of the deck.</span>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-[13px] font-medium text-muted">Recent proposals</h2>
        {runs.length ? (
          <ul className="flex flex-col gap-2">
            {runs.map((r) => (
              <Run key={r.id} run={r} />
            ))}
          </ul>
        ) : (
          <p className="card p-5 text-[13px] text-muted">No proposals made here yet.</p>
        )}
      </section>
    </div>
  );
}
