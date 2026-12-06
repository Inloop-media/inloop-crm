"use client";
// The services on a lead's page: shown as chips; "Edit" opens the same chips as the New lead form.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import ServiceChips from "@/components/ServiceChips";
import { setLeadServices } from "@/app/(crm)/actions";
import { splitServices } from "@/lib/constants";

export default function LeadServices({ leadId, service = "", canEdit }) {
  const router = useRouter();
  const [draft, setDraft] = useState(null); // null = reading
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const list = splitServices(service);

  if (draft !== null)
    return (
      <div className="flex flex-col gap-2">
        <ServiceChips value={draft} onChange={setDraft} disabled={pending} />
        {error && <p className="text-[12px] font-normal text-rose-400">{error}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={pending}
            className="btn-primary btn-sm"
            onClick={() =>
              start(async () => {
                setError("");
                const r = await setLeadServices(leadId, splitServices(draft)).catch(() => ({ ok: false, error: "Couldn't save — try again." }));
                if (!r.ok) return setError(r.error);
                setDraft(null);
                router.refresh();
              })
            }
          >
            {pending ? "Saving…" : "Save services"}
          </button>
          <button type="button" className="btn-ghost btn-sm" onClick={() => (setDraft(null), setError(""))}>
            Cancel
          </button>
        </div>
      </div>
    );

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {list.length ? list.map((s) => <span key={s} className="chip !py-0.5 text-[12px]">{s}</span>) : <span className="font-normal text-faint">—</span>}
      {canEdit && (
        <button type="button" onClick={() => setDraft(service)} className="inline-flex items-center gap-1 text-[12px] font-normal text-muted hover:text-brand">
          <Icon name="edit" size={12} /> Edit
        </button>
      )}
    </div>
  );
}
