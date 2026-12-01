"use client";
// A list of things waiting on someone: tick them, pick who takes over, move them in one go.
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { moveWork } from "@/app/(crm)/cover/actions";

/** items: [{ id, title, sub, href, late }] · people: [{ id, name, hint }] · word: "task" | "lead" | "brief" */
export default function CoverMove({ kind, word, fromId, items, people }) {
  const router = useRouter();
  const [off, setOff] = useState([]); // unticked
  const [to, setTo] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const on = items.filter((i) => !off.includes(i.id)).map((i) => i.id);
  const target = people.find((p) => p.id === to);
  const toggle = (id) => setOff((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const count = `${on.length} ${word}${on.length === 1 ? "" : "s"}`;
  const move = () =>
    start(async () => {
      setError("");
      setMsg("");
      const r = await moveWork(kind, fromId, on, to).catch(() => ({ ok: false, error: "Couldn't move — check your internet and try again." }));
      if (!r.ok) return setError(r.error);
      setMsg(`${r.moved} ${word}${r.moved === 1 ? "" : "s"} moved to ${target.name}.`);
      setOff([]);
      setTo("");
      router.refresh();
    });
  return (
    <div>
      <ul>
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
            <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--color-brand)]" aria-label={`Move ${i.title}`} checked={!off.includes(i.id)} onChange={() => toggle(i.id)} />
            <Link href={i.href} className="min-w-0 flex-1 hover:text-brand">
              <span className="block truncate text-[13.5px] font-medium">{i.title}</span>
              <span className={`block truncate text-[12px] ${i.late ? "text-rose-400" : "text-muted"}`}>{i.sub}</span>
            </Link>
            <Icon name="arrow" size={13} className="shrink-0 text-faint" />
          </li>
        ))}
      </ul>
      {items.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {items.length > 1 && (
            <button type="button" onClick={() => setOff(on.length ? items.map((i) => i.id) : [])} className="btn-ghost btn-sm">
              {on.length ? "Untick all" : "Tick all"}
            </button>
          )}
          <select className="field h-9 min-w-[180px] flex-1 py-0 text-[13px]" aria-label="Who takes over" value={to} disabled={pending} onChange={(e) => setTo(e.target.value)}>
            <option value="">Who takes over?</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.hint ? ` · ${p.hint}` : ""}
              </option>
            ))}
          </select>
          <button type="button" disabled={pending || !to || !on.length} onClick={move} className="btn-primary btn-sm">
            {pending ? "Moving…" : target && on.length ? `Give ${count} to ${target.name.split(" ")[0]}` : `Give ${count}`}
          </button>
        </div>
      )}
      {msg && <p className="mt-2 text-[12.5px] text-emerald-500">{msg}</p>}
      {error && <p className="mt-2 text-[12.5px] text-rose-400">{error}</p>}
    </div>
  );
}
