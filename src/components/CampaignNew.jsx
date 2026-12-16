"use client";
// "New campaign" on a brand's tasks: a name and optional dates. Also "Mark done" / "Active again" for one campaign.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { createCampaign, updateCampaign } from "@/app/(crm)/tasks/actions";

export default function CampaignNew({ brandId }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", starts_on: "", ends_on: "" });
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="btn-ghost btn-sm">
        <Icon name="plus" size={13} /> New campaign
      </button>
    );
  const save = (e) => {
    e.preventDefault();
    start(async () => {
      const r = await createCampaign(brandId, f).catch(() => ({ ok: false, error: "Couldn't save — try again." }));
      if (!r.ok) return setError(r.error);
      setOpen(false);
      setF({ name: "", starts_on: "", ends_on: "" });
      setError("");
      router.refresh();
    });
  };
  return (
    <form onSubmit={save} className="flex w-full flex-wrap items-end gap-2 rounded-2xl border border-line bg-panel-2 p-3">
      <label className="flex min-w-[200px] flex-1 flex-col gap-1 text-xs text-muted">
        Campaign name
        <input className="field" autoFocus maxLength={120} placeholder="e.g. Winter launch" value={f.name} onChange={set("name")} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        Starts
        <input type="date" className="field w-auto" value={f.starts_on} onChange={set("starts_on")} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        Ends
        <input type="date" className="field w-auto" value={f.ends_on} onChange={set("ends_on")} />
      </label>
      <button className="btn-primary" disabled={pending || !f.name.trim()}>
        Make campaign
      </button>
      <button type="button" className="btn-ghost" onClick={() => setOpen(false)} disabled={pending}>
        Cancel
      </button>
      {error && <p className="w-full text-xs text-rose-400">{error}</p>}
    </form>
  );
}

export function CampaignStatus({ id, done }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      disabled={pending}
      onClick={() => start(async () => (await updateCampaign(id, { status: done ? "active" : "done" }).catch(() => null), router.refresh()))}
      className="btn-ghost btn-sm"
    >
      <Icon name={done ? "refresh" : "check"} size={13} /> {done ? "Active again" : "Mark campaign done"}
    </button>
  );
}
