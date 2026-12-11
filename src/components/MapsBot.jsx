"use client";
// Google Maps lead bot: search a category in an area, get businesses with phone, email, website and address.
// Results arrive in a minute or two (Apify calls back); the page checks every 30s while a search runs.
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { makeLeadFromProspect, refreshBots, runMapsSearch, setProspectSkipped } from "@/app/(crm)/bots/linkedin/actions";

const IDEAS = ["cafes", "restaurants", "gyms", "salons", "dentists", "skin clinics", "real estate agents", "boutiques", "interior designers", "schools", "hotels", "jewellery shops", "car dealers", "coaching centres"];
const when = (d) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const USD_INR = 86; // for the rough rupee estimate

/** The search form: what, where, how many. */
export function MapsSearch({ running, price, contactPrice, startFee }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [category, setCategory] = useState("");
  const [area, setArea] = useState("");
  const [count, setCount] = useState(20);
  const [emails, setEmails] = useState(true);
  const [error, setError] = useState("");
  const n = Math.min(Math.max(Number(count) || 0, 1), 500);
  const usd = startFee + n * (price + (emails ? contactPrice : 0));

  // While a search runs, look for its results every 30s (the webhook usually brings them sooner)
  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      await refreshBots("maps").catch(() => {});
      router.refresh();
    }, 30000);
    return () => clearInterval(t);
  }, [running, router]);

  const submit = (e) => {
    e.preventDefault();
    start(async () => {
      setError("");
      const r = await runMapsSearch({ category, area, count: n, emails });
      if (!r.ok) return setError(r.error);
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="card rise p-5">
      <h2 className="text-[15px] font-medium">New search</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1.2fr_1.2fr_0.6fr]">
        <label className="flex flex-col gap-1.5 text-[12px] text-muted">
          What to search
          <input className="field" list="maps-ideas" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="e.g. cafes" required />
          <datalist id="maps-ideas">
            {IDEAS.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        </label>
        <label className="flex flex-col gap-1.5 text-[12px] text-muted">
          Area
          <input className="field" value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Noida Sector 18" required />
        </label>
        <label className="flex flex-col gap-1.5 text-[12px] text-muted">
          How many
          <input className="field" type="number" min={1} max={500} value={count} onChange={(e) => setCount(e.target.value)} required />
        </label>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-muted">
          <input type="checkbox" checked={emails} onChange={(e) => setEmails(e.target.checked)} className="h-4 w-4 accent-[var(--color-brand)]" />
          Find emails too (from their websites)
        </label>
        <span className="ml-auto text-[12px] text-faint" title="Apify charges per business found; the search stops at a little over this">
          ≈ ${usd.toFixed(2)} (₹{Math.ceil(usd * USD_INR)})
        </span>
        <button disabled={pending || running} className="btn-primary btn-sm">
          <Icon name="search" size={13} /> {running ? "Searching…" : pending ? "Starting…" : "Search"}
        </button>
      </div>
      {error && <p className="mt-3 rounded-xl bg-rose-400/10 px-3 py-2 text-[13px] text-rose-400">{error}</p>}
      {running && <p className="mt-3 text-[12.5px] text-muted">Searching Google Maps… results show up here in a minute or two (bigger searches take longer).</p>}
    </form>
  );
}

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

/** The businesses found, as a table — with Make lead / Skip and a CSV download. */
export function MapsResults({ rows, show, canOpenLeads, file = "" }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const act = (id, fn) => {
    setBusy(id);
    setError("");
    fn()
      .then((r) => {
        if (!r?.ok) setError(r?.error || "Couldn't do that.");
        else if (r.leadId && canOpenLeads) router.push(`/leads/${r.leadId}`);
        else router.refresh();
      })
      .finally(() => setBusy(""));
  };
  const download = () => {
    const head = ["Name", "Category", "Phone", "Email", "Website", "Location", "Rating", "Reviews", "Google Maps"];
    const body = rows.map((r) => [r.name, r.category, r.phone, r.email, r.website, r.address, r.rating ?? "", r.reviews, r.post_url].map(csvCell).join(","));
    const blob = new Blob([[head.map(csvCell).join(","), ...body].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `google-maps-${(file || show).replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase()}.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (!rows.length) return null;
  return (
    <section className="card rise overflow-hidden">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <span className="text-[13px] text-muted">{rows.length} businesses</span>
        {error && <span className="text-[12.5px] text-rose-400">{error}</span>}
        <button onClick={download} className="btn-ghost btn-sm ml-auto">
          <Icon name="download" size={13} /> Download CSV
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[12.5px]">
          <thead className="bg-panel-2 text-[11px] uppercase tracking-wide text-muted">
            <tr>
              {["Name", "Phone", "Email", "Website", "Location", "Rating", ""].map((h) => (
                <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line align-top">
                <td className="min-w-[180px] px-3 py-2.5">
                  <span className="block font-medium">{r.name}</span>
                  {r.category && <span className="block text-[11.5px] text-muted">{r.category}</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">{r.phone ? <a href={`tel:${r.phone.replace(/\s+/g, "")}`} className="hover:underline">{r.phone}</a> : <span className="text-faint">—</span>}</td>
                <td className="max-w-[220px] px-3 py-2.5">
                  {r.email ? (
                    r.email.split(",").map((e) => (
                      <a key={e} href={`mailto:${e.trim()}`} className="block truncate hover:underline">
                        {e.trim()}
                      </a>
                    ))
                  ) : (
                    <span className="text-faint">—</span>
                  )}
                </td>
                <td className="max-w-[180px] px-3 py-2.5">
                  {r.website ? (
                    <a href={r.website} target="_blank" rel="noreferrer" className="block truncate hover:underline">
                      {r.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                    </a>
                  ) : (
                    <span className="text-faint">—</span>
                  )}
                </td>
                <td className="min-w-[200px] max-w-[280px] px-3 py-2.5 text-ink/80">
                  {r.address || <span className="text-faint">—</span>}
                  {r.post_url && (
                    <a href={r.post_url} target="_blank" rel="noreferrer" className="mt-0.5 flex items-center gap-1 text-[11.5px] text-muted hover:text-ink">
                      <Icon name="pin" size={11} /> Open in Maps
                    </a>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{r.rating ? `${r.rating} ★ (${r.reviews})` : <span className="text-faint">—</span>}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right">
                  {show === "new" && (
                    <span className="inline-flex gap-1.5">
                      <button onClick={() => act(r.id, () => makeLeadFromProspect(r.id))} disabled={busy === r.id} className="btn-primary btn-sm">
                        Make lead
                      </button>
                      <button onClick={() => act(r.id, () => setProspectSkipped(r.id, true))} disabled={busy === r.id} className="btn-ghost btn-sm">
                        Skip
                      </button>
                    </span>
                  )}
                  {show === "skipped" && (
                    <button onClick={() => act(r.id, () => setProspectSkipped(r.id, false))} disabled={busy === r.id} className="btn-ghost btn-sm">
                      Bring back
                    </button>
                  )}
                  {show === "lead" && r.lead_id && canOpenLeads && (
                    <a href={`/leads/${r.lead_id}`} className="btn-ghost btn-sm">
                      Open lead
                    </a>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Recent searches: what, where, how many found, what it cost. */
export function MapsRuns({ runs }) {
  if (!runs.length) return null;
  return (
    <section className="card rise p-5">
      <h2 className="text-[15px] font-medium">Recent searches</h2>
      <ul className="mt-2">
        {runs.map((r) => {
          const [what, where, n] = r.queries || [];
          return (
            <li key={r.id} className="flex items-center gap-3 border-b border-line py-2.5 text-[12.5px] last:border-0">
              <span className={`h-2 w-2 shrink-0 rounded-full ${r.status === "running" ? "animate-pulse bg-amber-400" : r.status === "done" ? "bg-emerald-500" : "bg-rose-500"}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">
                  {what || "—"} <span className="text-muted">in</span> {where || "—"}
                  {n && <span className="text-faint"> · {n}</span>}
                </span>
                <span className={`block text-[11.5px] text-muted ${r.status === "failed" ? "break-words" : "truncate"}`}>
                  {when(r.created_at)} · {r.by?.name?.split(" ")[0] || "—"} ·{" "}
                  {r.status === "running" ? "Searching…" : r.status === "failed" ? r.error || "Failed" : `${r.found} found · ${r.added} new`}
                </span>
              </span>
              {r.status !== "running" && <span className="shrink-0 tabular-nums text-faint">${Number(r.cost_usd).toFixed(2)}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
