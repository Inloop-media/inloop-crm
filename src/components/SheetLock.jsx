"use client";
// The team's Google Sheet → content calendar: check what's new, tick what should go in, lock it.
import { useState, useTransition } from "react";
import Icon from "@/components/Icon";
import { checkContentSheet, lockContentSheet, saveContentSheetLink } from "@/app/(crm)/calendar/actions";
import { taskKindLabel } from "@/lib/constants";

const when = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short" });
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const TYPE = { add: ["New", "bg-emerald-500/15 text-emerald-400"], edit: ["Changed", "bg-amber-400/15 text-amber-400"], remove: ["Removed", "bg-rose-500/15 text-rose-400"] };
const nice = (f, v) => (f === "publish_on" && v ? day(v) : f === "kind" && v ? taskKindLabel(v) : v);

/** Can it be ticked? A post that's already a task is never deleted from here. */
const stays = (c) => c.type === "remove" && c.tasked;

function Change({ c, on, toggle }) {
  const [open, setOpen] = useState(false);
  const [label, tone] = TYPE[c.type];
  const moved = c.fields?.find((f) => f.id === "publish_on");
  const rest = (c.fields || []).filter((f) => f.id !== "publish_on");
  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <input type="checkbox" checked={on} disabled={stays(c)} onChange={toggle} aria-label={c.title} className="mt-1 h-4 w-4 shrink-0 accent-current" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${tone}`}>{label}</span>
            <span className="min-w-0 break-words text-sm font-medium">{c.title}</span>
          </div>
          <p className="mt-0.5 text-xs text-muted">
            {day(c.publish_on)}
            {moved && ` → ${day(moved.to)}`} · {taskKindLabel(c.kind)}
            {rest.length > 0 && ` · ${rest.map((f) => f.label).join(", ")}`}
            {c.type === "edit" && c.tasked && " · its task updates too"}
          </p>
          {stays(c) && <p className="mt-1 text-xs text-rose-400">Already given as a task, so it stays on the calendar. Delete it there if it’s really dropped.</p>}
          {rest.length > 0 && (
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="mt-1 text-xs text-muted underline underline-offset-2 hover:text-ink">
              {open ? "Hide" : "See what changed"}
            </button>
          )}
          {open &&
            rest.map((f) => (
              <div key={f.id} className="mt-2 rounded-2xl bg-panel p-3 text-xs">
                <p className="font-medium">{f.label}</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-muted">Calendar: {nice(f.id, f.from) || "(empty)"}</p>
                <p className="mt-1 whitespace-pre-wrap break-words">Sheet: {nice(f.id, f.to) || "(empty)"}</p>
              </div>
            ))}
        </div>
      </div>
    </li>
  );
}

export default function SheetLock({ link, last }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(!link);
  const [url, setUrl] = useState(link);
  const [plan, setPlan] = useState(null);
  const [on, setOn] = useState(new Set());
  const [result, setResult] = useState(null);

  const run = (fn) =>
    start(async () => {
      setError("");
      const r = await fn().catch(() => ({ ok: false, error: "Something went wrong — check your internet and try again." }));
      if (!r.ok) setError(r.error);
      return r;
    });
  const saveLink = () =>
    run(async () => {
      const r = await saveContentSheetLink(url);
      if (r.ok) setEditing(false), setPlan(null);
      return r;
    });
  const check = () =>
    run(async () => {
      setResult(null);
      const r = await checkContentSheet();
      if (r.ok) {
        setPlan(r);
        setOn(new Set(r.brands.flatMap((b) => b.changes).filter((c) => !stays(c) && !c.first).map((c) => c.key)));
      }
      return r;
    });
  const all = plan ? plan.brands.flatMap((b) => b.changes) : [];
  const lock = () =>
    run(async () => {
      const r = await lockContentSheet({ take: [...on], seen: all.map((c) => c.key) });
      // After an error some posts may already be in: the list has to be made again
      setPlan(null);
      if (r.ok) setResult(r);
      return r;
    });
  const toggle = (keys, tick) =>
    setOn((was) => {
      const next = new Set(was);
      for (const k of keys) if (tick) next.add(k); else next.delete(k);
      return next;
    });
  const changed = plan ? plan.brands.filter((b) => b.changes.length) : [];
  const undated = plan ? plan.brands.filter((b) => b.undated) : [];

  if (editing)
    return (
      <form
        className="card flex flex-col gap-3 !rounded-3xl p-5"
        onSubmit={(e) => {
          e.preventDefault();
          saveLink();
        }}
      >
        <label htmlFor="sheet-link" className="text-sm font-medium">
          Link of the team’s Google Sheet
        </label>
        <input id="sheet-link" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" className="field" />
        <p className="text-xs text-muted">One tab per brand, named after the brand. In the sheet: Share → “Anyone with the link” → Viewer.</p>
        {error && <p className="text-xs text-rose-400">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={pending} className="btn-primary btn-sm">
            {pending ? "Saving…" : "Save"}
          </button>
          {link && (
            <button type="button" onClick={() => setEditing(false)} className="btn-ghost btn-sm">
              Cancel
            </button>
          )}
        </div>
      </form>
    );

  return (
    <div className="flex flex-col gap-4">
      <section className="card flex flex-wrap items-center gap-3 !rounded-3xl p-5">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{last ? `Locked ${when.format(new Date(last.at))} by ${last.by}` : "Not locked yet"}</p>
          <p className="text-xs text-muted">
            {last ? `${last.added} added, ${last.changed} changed, ${last.removed} removed. ` : ""}
            <a href={link || url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
              Open the sheet
            </a>{" "}
            ·{" "}
            <button type="button" onClick={() => setEditing(true)} className="underline underline-offset-2 hover:text-ink">
              Change link
            </button>
          </p>
        </div>
        <button type="button" onClick={check} disabled={pending} className={plan ? "btn-ghost btn-sm" : "btn-primary btn-sm"}>
          {pending && !plan ? "Reading the sheet…" : plan ? "Check again" : "Check for changes"}
        </button>
      </section>

      {error && <p className="text-sm text-rose-400">{error}</p>}
      {result && (
        <section className="card !rounded-3xl p-5 text-sm">
          <p className="font-medium">
            Calendar updated: {result.added} added, {result.changed} changed, {result.removed} removed.
          </p>
          {result.later > 0 && <p className="mt-1 text-muted">{plural(result.later, "more change")} came into the sheet after you checked. Check again to see them.</p>}
          {result.failed.map((f, i) => (
            <p key={i} className="mt-1 text-rose-400">
              Not saved — {f}
            </p>
          ))}
        </section>
      )}

      {plan && (
        <>
          {!changed.length && <p className="card !rounded-3xl p-5 text-sm">The calendar already matches the sheet.</p>}
          {all.some((c) => c.first) && (
            <p className="text-sm text-muted">Some posts are different in the sheet and on the calendar, and this is their first lock. They aren’t ticked: tick one only if the sheet is the right version.</p>
          )}
          {changed.map((b) => {
            const keys = b.changes.filter((c) => !stays(c)).map((c) => c.key);
            const every = keys.length > 0 && keys.every((k) => on.has(k));
            return (
              <section key={b.id} className="card !rounded-3xl px-5 py-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-medium">{b.name}</h2>
                  {keys.length > 1 && (
                    <button type="button" onClick={() => toggle(keys, !every)} className="text-xs text-muted underline underline-offset-2 hover:text-ink">
                      {every ? "Untick all" : "Tick all"}
                    </button>
                  )}
                </div>
                <ul className="mt-1">
                  {[...b.changes].sort((x, y) => (y.type === "add") - (x.type === "add")).map((c) => (
                    <Change key={c.key} c={c} on={on.has(c.key)} toggle={() => toggle([c.key], !on.has(c.key))} />
                  ))}
                </ul>
              </section>
            );
          })}
          {(undated.length > 0 || plan.unknown.length > 0) && (
            <div className="text-xs text-muted">
              {undated.length > 0 && <p>Ideas without a date are left out: {undated.map((b) => `${b.name} ${b.undated}`).join(", ")}.</p>}
              {plan.unknown.length > 0 && <p className="mt-1">These tabs don’t match an active brand’s name: {plan.unknown.join(", ")}.</p>}
            </div>
          )}
          <div className="sticky bottom-28 lg:bottom-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={lock} disabled={pending} className="btn-primary">
              <Icon name="lock" size={14} /> {pending ? "Working…" : on.size ? `Lock & update calendar (${on.size})` : "Lock with no changes"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
