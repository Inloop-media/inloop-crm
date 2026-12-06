"use client";
// A brand's important dates (festivals, launches, anniversaries, sales). Opened from the content calendar;
// they show on the month grid so posts can be planned around them.
import { useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { addBrandDate, deleteBrandDate } from "@/app/(crm)/calendar/actions";
import { DATE_KINDS, dateKind } from "@/lib/brandDates";

const fmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtYearly = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export default function BrandDates({ brandId, brandName, dates = [], canEdit, defaultDate }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ date: defaultDate, title: "", kind: "festival", yearly: false, note: "" });
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn-ghost btn-sm">
        <Icon name="pin" size={13} /> Important dates{dates.length ? ` · ${dates.length}` : ""}
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[60] grid place-items-center p-4">
            <button aria-label="Close" onClick={() => setOpen(false)} className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
            <div className="pop relative flex max-h-[90svh] w-full max-w-lg flex-col gap-4 overflow-y-auto p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-medium">Important dates · {brandName}</h2>
                  <p className="text-xs text-muted">Festivals, launches, anniversaries — they show on the calendar so posts are planned around them.</p>
                </div>
                <button type="button" onClick={() => setOpen(false)} className="icon-btn !h-8 !w-8" aria-label="Close">
                  <Icon name="x" size={14} />
                </button>
              </div>

              {dates.length ? (
                <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
                  {dates.map((d) => {
                    const k = dateKind(d.kind);
                    const day = new Date(`${d.date}T00:00:00Z`);
                    return (
                      <li key={d.id} className="flex items-center gap-3 px-3 py-2.5">
                        <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: k.color }} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{d.title}</div>
                          <div className="text-xs text-muted">
                            {d.yearly ? `${fmtYearly.format(day)} · every year` : fmt.format(day)} · {k.label}
                            {d.note && ` · ${d.note}`}
                          </div>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() =>
                              confirm(`Remove “${d.title}”?`) &&
                              start(async () => {
                                const r = await deleteBrandDate(d.id);
                                if (!r.ok) return setError(r.error);
                                router.refresh();
                              })
                            }
                            className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:text-rose-400"
                            aria-label={`Remove ${d.title}`}
                          >
                            <Icon name="trash" size={13} />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-sm text-muted">No dates yet.</p>
              )}

              {canEdit && (
                <form
                  className="flex flex-col gap-3 border-t border-line pt-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    start(async () => {
                      setError("");
                      const r = await addBrandDate(brandId, f).catch(() => ({ ok: false, error: "Couldn't save — try again." }));
                      if (!r.ok) return setError(r.error);
                      setF((v) => ({ ...v, title: "", note: "" }));
                      router.refresh();
                    });
                  }}
                >
                  <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">Add a date</div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="label" htmlFor="bd-title">What is it?</label>
                      <input id="bd-title" className="field" maxLength={120} value={f.title} onChange={set("title")} placeholder="e.g. Diwali, store launch" required />
                    </div>
                    <div>
                      <label className="label" htmlFor="bd-date">Date</label>
                      <input id="bd-date" type="date" className="field" value={f.date} onChange={set("date")} required />
                    </div>
                    <div>
                      <label className="label" htmlFor="bd-kind">Kind</label>
                      <select id="bd-kind" className="field" value={f.kind} onChange={set("kind")}>
                        {DATE_KINDS.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label" htmlFor="bd-note">Note (optional)</label>
                      <input id="bd-note" className="field" maxLength={500} value={f.note} onChange={set("note")} placeholder="e.g. 20% off all week" />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-[13px] text-muted">
                    <input type="checkbox" checked={f.yearly} onChange={set("yearly")} /> Repeats every year (anniversaries, festivals on a fixed date)
                  </label>
                  <button disabled={pending} className="btn-primary btn-sm self-start">
                    <Icon name="plus" size={13} /> {pending ? "Adding…" : "Add date"}
                  </button>
                </form>
              )}
              {error && <p className="text-xs text-rose-400">{error}</p>}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
