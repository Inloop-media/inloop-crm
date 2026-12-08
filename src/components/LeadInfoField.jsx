"use client";
// One box at the top of a lead (budget, location, phone, email, source): shows the value; admin and the
// CBOs get "Edit", which swaps it for a field right there.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { setLeadInfo } from "@/app/(crm)/actions";

export default function LeadInfoField({ leadId, field, value = "", canEdit, options, children }) {
  const router = useRouter();
  const [draft, setDraft] = useState(null); // null = reading
  const [pending, start] = useTransition();
  const [error, setError] = useState("");

  if (draft !== null) {
    const save = () =>
      start(async () => {
        setError("");
        const r = await setLeadInfo(leadId, field, draft).catch(() => ({ ok: false, error: "Couldn't save — try again." }));
        if (!r.ok) return setError(r.error);
        setDraft(null);
        router.refresh();
      });
    const list = field === "source" ? options : null;
    return (
      <div className="flex flex-col gap-2">
        {list ? (
          <select className="field py-1.5 text-[13px] capitalize" value={draft} onChange={(e) => setDraft(e.target.value)} disabled={pending} autoFocus>
            {list.map((o) => (
              <option key={o} value={o}>
                {o.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        ) : (
          <>
            <input
              className="field py-1.5 text-[13px] font-normal"
              type={field === "email" ? "email" : field === "phone" ? "tel" : "text"}
              value={draft}
              list={options ? `opts-${field}` : undefined}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
              disabled={pending}
              autoFocus
            />
            {options && (
              <datalist id={`opts-${field}`}>
                {options.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            )}
          </>
        )}
        {error && <p className="text-[12px] font-normal text-rose-400">{error}</p>}
        <div className="flex gap-2">
          <button type="button" disabled={pending} className="btn-primary btn-sm" onClick={save}>
            {pending ? "Saving…" : "Save"}
          </button>
          <button type="button" className="btn-ghost btn-sm" onClick={() => (setDraft(null), setError(""))}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-start gap-1">
      {children || <span className="font-normal text-faint">—</span>}
      {canEdit && (
        <button type="button" onClick={() => setDraft(value || "")} className="inline-flex items-center gap-1 text-[12px] font-normal text-muted hover:text-brand">
          <Icon name="edit" size={12} /> Edit
        </button>
      )}
    </div>
  );
}
