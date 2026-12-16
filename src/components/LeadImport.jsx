"use client";
// Bulk upload leads from a sheet: a Google Sheet link or an .xlsx / .csv file. The sheet is read in the browser,
// you see what will be added (and what's skipped, and why), then one tap saves them.
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import FileDrop from "@/components/FileDrop";
import { fetchLeadSheet, importLeads } from "@/app/(crm)/leads/import/actions";
import { parseCSV } from "@/lib/sheetImport";
import { MAX_IMPORT, rowsToLeads } from "@/lib/leadImport";

const SHEET = /\.(xlsx|csv)$/i;

export default function LeadImport({ people = [], forMe = false }) {
  const router = useRouter();
  const [tab, setTab] = useState("link");
  const [link, setLink] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const [to, setTo] = useState("");
  const [pending, start] = useTransition();

  const reset = () => (setResult(null), setError(""), setDone(null));
  const show = (rows) => {
    const r = rowsToLeads(rows);
    if (r.error) return setError(r.error);
    if (!r.leads.length) return setError("No leads found in that sheet (every row needs a name and a phone or email).");
    if (r.leads.length > MAX_IMPORT) return setError(`That's ${r.leads.length} leads. Upload up to ${MAX_IMPORT} at a time.`);
    setResult(r);
  };
  const fromLink = () =>
    start(async () => {
      reset();
      const res = await fetchLeadSheet(link);
      if (!res.ok) return setError(res.error);
      show(parseCSV(res.text));
    });
  const fromFile = (file) =>
    start(async () => {
      reset();
      if (!file) return;
      if (!SHEET.test(file.name)) return setError("Upload an .xlsx or .csv file.");
      try {
        if (/\.csv$/i.test(file.name)) return show(parseCSV(await file.text()));
        const { default: readXlsxFile } = await import("read-excel-file/browser");
        const all = await readXlsxFile(file);
        const tab1 = (Array.isArray(all) ? all : []).find((s) => s?.data?.length);
        if (!tab1) return setError("That file has no data.");
        show(tab1.data);
      } catch (e) {
        console.error("Lead import:", e);
        setError("Couldn't read that file. Upload an .xlsx or .csv file (in Google Sheets: File → Download).");
      }
    });
  const save = () =>
    start(async () => {
      const res = await importLeads(
        result.leads.map(({ line, ...l }) => l),
        to,
      );
      if (!res.ok) return setError(res.error);
      setDone(res);
      setResult(null);
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-4">
      <FileDrop accept={SHEET} label="Drop the sheet to upload leads" hint=".xlsx or .csv" onFiles={([f]) => (setTab("file"), fromFile(f))} />

      <section className="card flex flex-col gap-4 p-5">
        <nav className="seg flex w-fit p-1 text-xs">
          {[
            ["link", "Google Sheet link"],
            ["file", "Upload .xlsx / .csv"],
          ].map(([k, l]) => (
            <button key={k} onClick={() => (setTab(k), reset())} data-on={tab === k} className="seg-item text-xs">
              {l}
            </button>
          ))}
        </nav>

        {tab === "link" ? (
          <form className="flex flex-col gap-2" onSubmit={(e) => (e.preventDefault(), fromLink())}>
            <div className="flex gap-2">
              <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" className="field" required />
              <button disabled={pending} className="btn-primary btn-sm shrink-0">{pending ? "Reading…" : "Read sheet"}</button>
            </div>
            <p className="text-[11px] text-muted">The sheet must be shared as &quot;Anyone with the link can view&quot;. Open the right tab and copy the link from the address bar.</p>
          </form>
        ) : (
          <label className="well-empty flex cursor-pointer flex-col items-center gap-2 px-4 py-8 text-center text-sm text-muted hover:text-ink">
            <Icon name="upload" size={18} />
            {pending ? "Reading…" : "Drag the .xlsx / .csv here, or click to choose"}
            <input type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => fromFile(e.target.files?.[0])} />
          </label>
        )}

        <p className="text-xs text-muted">
          Columns we read (any order): <b className="font-medium text-ink">Name</b> (or First / Last name), <b className="font-medium text-ink">Phone</b> or <b className="font-medium text-ink">Email</b>, Company, City, Service, Budget, Source, Notes. Any other column goes into the lead&apos;s notes. Leads already in the CRM (same phone or email) are skipped.
        </p>

        {error && <p className="rounded-xl bg-rose-400/10 px-3 py-2 text-sm text-rose-400">{error}</p>}
        {done && (
          <div className="rounded-xl bg-emerald-400/10 px-4 py-3 text-sm text-emerald-400">
            <b className="font-medium">{done.added} lead{done.added === 1 ? "" : "s"} added</b>
            {done.already ? ` · ${done.already} already in the CRM, skipped` : ""}
            {done.bad ? ` · ${done.bad} missing a name or contact` : ""}.{" "}
            <Link href="/leads?view=list" className="underline">See them in Leads</Link>
          </div>
        )}
      </section>

      {result && (
        <section className="card flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-[15px] font-medium">{result.leads.length} lead{result.leads.length === 1 ? "" : "s"} ready</h2>
            {result.repeats > 0 && <span className="text-xs text-muted">{result.repeats} repeated in the sheet, kept once</span>}
            {result.bad.length > 0 && <span className="text-xs text-amber-400">{result.bad.length} row{result.bad.length === 1 ? "" : "s"} skipped (no name, or no phone / email)</span>}
            <div className="ml-auto flex items-center gap-2">
              {forMe ? (
                <span className="text-xs text-muted">They&apos;ll be assigned to you</span>
              ) : (
                <select value={to} onChange={(e) => setTo(e.target.value)} className="field w-auto py-1.5 text-sm">
                  <option value="">Nobody yet</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
              <button onClick={save} disabled={pending} className="btn-primary btn-sm">{pending ? "Adding…" : `Add ${result.leads.length} lead${result.leads.length === 1 ? "" : "s"}`}</button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {result.columns.map((c) => (
              <span key={c.name} className="rounded-full bg-panel-2 px-2 py-0.5 text-muted">{c.name} → <b className="font-medium text-ink">{c.field}</b></span>
            ))}
          </div>

          <div className="max-h-[50svh] overflow-auto rounded-xl border border-line">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-panel text-xs text-muted">
                <tr>{["Row", "Name", "Phone", "Email", "Company", "City", "Service"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {result.leads.slice(0, 200).map((l) => (
                  <tr key={l.line} className="border-t border-line">
                    <td className="px-3 py-2 text-muted">{l.line}</td>
                    <td className="px-3 py-2">{[l.first_name, l.last_name].filter(Boolean).join(" ")}</td>
                    <td className="px-3 py-2">{l.phone}</td>
                    <td className="px-3 py-2">{l.email}</td>
                    <td className="px-3 py-2">{l.brand}</td>
                    <td className="px-3 py-2">{l.location}</td>
                    <td className="px-3 py-2">{l.service}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.leads.length > 200 && <p className="text-xs text-muted">Showing the first 200. All {result.leads.length} will be added.</p>}
        </section>
      )}
    </div>
  );
}
