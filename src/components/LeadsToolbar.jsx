"use client";

import { useRouter, useSearchParams } from "next/navigation";
import Icon from "@/components/Icon";
import { SERVICES, STATUS_NAMES } from "@/lib/constants";

const NAMES = { manual: "Added by hand", existing: "Existing client", linkedin: "LinkedIn", rera: "RERA", meta_ads: "Meta ads", google_maps: "Google Maps" };
const sourceName = (s) => NAMES[s] || s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

export default function LeadsToolbar({ members, showOwner, statuses = STATUS_NAMES, showStatus = true, sources = [], total = 0 }) {
  const router = useRouter();
  const params = useSearchParams();

  const go = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    // An exact status replaces the stage chip
    if (key === "status") next.delete("stage");
    router.push(`/leads?${next.toString()}`);
  };


  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <form
        className="relative min-w-[220px] flex-1 sm:max-w-md"
        onSubmit={(e) => {
          e.preventDefault();
          go("q", new FormData(e.currentTarget).get("q"));
        }}
      >
        <Icon name="search" size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-faint" />
        <input name="q" defaultValue={params.get("q") || ""} placeholder="Search name, brand, phone, IM-…" className="field rounded-full border-transparent py-2.5 pl-11 shadow-[var(--card-shadow)]" />
      </form>

      {showOwner && (
        <select value={params.get("owner") || ""} onChange={(e) => go("owner", e.target.value)} className="field w-auto rounded-full border-transparent py-2.5 shadow-[var(--card-shadow)]">
          <option value="">Everyone</option>
          <option value="unassigned">Unassigned</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      )}

      <select value={params.get("service") || ""} onChange={(e) => go("service", e.target.value)} className="field w-auto rounded-full border-transparent py-2.5 shadow-[var(--card-shadow)]">
        <option value="">All services</option>
        {SERVICES.filter((s) => !s.startsWith("Not sure")).map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>

      <select aria-label="Where the lead came from" value={params.get("source") || ""} onChange={(e) => go("source", e.target.value)} className="field w-auto rounded-full border-transparent py-2.5 shadow-[var(--card-shadow)]">
        <option value="">All sources · {total}</option>
        {sources.map(([s, n]) => (
          <option key={s} value={s}>
            {sourceName(s)} · {n}
          </option>
        ))}
      </select>

      {showStatus && (
        <select value={params.get("status") || ""} onChange={(e) => go("status", e.target.value)} className="field w-auto rounded-full border-transparent py-2.5 shadow-[var(--card-shadow)]">
          <option value="">All statuses</option>
          {statuses.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      )}

    </div>
  );
}
