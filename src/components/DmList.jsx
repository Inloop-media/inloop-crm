"use client";
// The people list on Direct messages, with a WhatsApp-style search on top: it filters people by name and
// finds messages that have the words (tap one to open the chat at that message).
import { useEffect, useState } from "react";
import Link from "next/link";
import Icon from "@/components/Icon";
import { Avatar } from "@/components/ui";
import { searchDm } from "@/app/(crm)/dm/actions";

const IST = "Asia/Kolkata";
const timeFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit" });
const dateFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short" });
const keyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: IST });
const nowMs = () => Date.now();
const when = (d) => (keyFmt.format(new Date(d)) === keyFmt.format(new Date(nowMs())) ? timeFmt.format(new Date(d)) : dateFmt.format(new Date(d)));

/** The text around the first match, with the match in bold. */
function Snippet({ text, q }) {
  const at = text.toLowerCase().indexOf(q.toLowerCase());
  if (at < 0) return <>{text}</>;
  const start = Math.max(0, at - 30);
  return (
    <>
      {start > 0 && "…"}
      {text.slice(start, at)}
      <b className="font-semibold text-ink">{text.slice(at, at + q.length)}</b>
      {text.slice(at + q.length)}
    </>
  );
}

/**
 *   people   [{ id, name, label, last, preview, unread }] — conversations first
 *   activeId the open conversation
 *   meId     me
 */
export default function DmList({ people, activeId, meId }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState([]);
  const [searching, setSearching] = useState(false);
  const term = q.trim();

  useEffect(() => {
    if (term.length < 2) return;
    let live = true;
    const t = setTimeout(async () => {
      setSearching(true);
      const r = await searchDm(term).catch(() => null);
      if (live) {
        setHits(r?.ok ? r.hits : []);
        setSearching(false);
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [term]);

  const byId = Object.fromEntries(people.map((p) => [p.id, p]));
  const shown = term ? people.filter((p) => p.name.toLowerCase().includes(term.toLowerCase())) : people;
  const found = term.length >= 2 ? hits : [];

  return (
    <>
      <div className="border-b border-line px-3 py-2.5">
        <label className="flex items-center gap-2 rounded-xl bg-panel-2 px-3 py-2 text-muted focus-within:ring-2 focus-within:ring-brand/30">
          <Icon name="search" size={14} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people or messages" className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-faint" />
          {q && (
            <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="text-faint hover:text-ink">
              <Icon name="x" size={13} />
            </button>
          )}
        </label>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto p-2">
        {term && shown.length > 0 && <li className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-faint">People</li>}
        {shown.map((c) => {
          const on = c.id === activeId;
          return (
            <li key={c.id}>
              <Link href={`/dm?with=${c.id}`} onClick={() => setQ("")} className={`flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition ${on ? "bg-brand/10 ring-1 ring-inset ring-brand/30" : "hover:bg-panel-2"}`}>
                <Avatar name={c.name} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className={`min-w-0 flex-1 truncate text-[14px] ${c.unread ? "font-semibold" : "font-medium"}`}>{c.name}</span>
                    {c.last && <span className={`shrink-0 text-[10.5px] ${c.unread ? "font-semibold text-brand" : "text-faint"}`}>{when(c.last)}</span>}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className={`min-w-0 flex-1 truncate text-[12px] ${c.unread ? "text-ink" : "text-muted"}`}>{c.preview || c.label}</span>
                    {c.unread > 0 && <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-brand px-1.5 text-[10px] font-bold text-white">{c.unread}</span>}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
        {term.length >= 2 && (
          <>
            <li className="px-2.5 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-faint">Messages</li>
            {found.map((h) => {
              const who = byId[h.other];
              if (!who) return null;
              return (
                <li key={h.id}>
                  <Link href={`/dm?with=${h.other}&m=${h.id}`} onClick={() => setQ("")} className="flex items-start gap-3 rounded-xl px-2.5 py-2.5 transition hover:bg-panel-2">
                    <Avatar name={who.name} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{who.name}</span>
                        <span className="shrink-0 text-[10.5px] text-faint">{when(h.created_at)}</span>
                      </span>
                      <span className="line-clamp-2 break-words text-[12px] text-muted">
                        {h.from_id === meId && "You: "}
                        <Snippet text={h.body} q={term} />
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
            {!found.length && <li className="px-2.5 py-3 text-[12.5px] text-muted">{searching ? "Searching…" : "No messages found."}</li>}
          </>
        )}
        {term.length === 1 && !shown.length && <li className="px-4 py-6 text-center text-sm text-muted">No one by that name.</li>}
        {!people.length && (
          <li className="px-4 py-10 text-center text-sm text-muted">
            No one to message yet. Once you&apos;re in a group with a manager (Team page), they show up here.
          </li>
        )}
      </ul>
    </>
  );
}
