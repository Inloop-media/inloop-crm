"use client";
// Email the lead from your own Gmail, right here. Sent emails show below (and on the lead's history).
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import ConnectGmail from "@/components/ConnectGmail";

const MAX = 4 * 1024 * 1024;
const kb = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const when = (d) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function LeadEmail({ leadId, emails, connected, from, threads = [], meId, firstName = "" }) {
  const router = useRouter();
  const fileRef = useRef(null);
  const blank = { to: emails[0] || "", cc: "", subject: "", body: firstName ? `Hi ${firstName},\n\n` : "" };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(blank);
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [showCc, setShowCc] = useState(false);
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  const size = files.reduce((n, x) => n + x.size, 0);

  if (!connected)
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm text-muted">Connect your Gmail once, then email this lead from here — it goes from your own address and shows in your Sent folder.</p>
        <ConnectGmail />
      </div>
    );

  const send = async (e) => {
    e.preventDefault();
    if (size > MAX) return setMsg({ error: "Files together can be up to 4 MB — share bigger ones as a Drive link." });
    setBusy(true);
    setMsg(null);
    const body = new FormData();
    for (const [k, v] of Object.entries(f)) body.set(k, v);
    files.forEach((x) => body.append("files", x));
    const r = await fetch(`/api/leads/${leadId}/email`, { method: "POST", body })
      .then((res) => res.json())
      .catch(() => ({ ok: false, error: "Couldn't reach the CRM — check your internet." }));
    setBusy(false);
    if (!r.ok) return setMsg(r);
    setMsg({ done: `Sent to ${f.to}` });
    setF(blank);
    setFiles([]);
    setOpen(false);
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-4">
      {!open ? (
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => (setOpen(true), setMsg(null))} className="btn-primary btn-sm">
            <Icon name="mail" size={13} /> Write an email
          </button>
          <span className="text-xs text-muted">Goes from {from}</span>
          <ConnectGmail className="text-xs text-muted underline hover:text-ink">Reconnect Gmail</ConnectGmail>
          {msg?.done && <span className="text-xs text-emerald-500">✓ {msg.done}</span>}
        </div>
      ) : (
        <form onSubmit={send} className="flex flex-col gap-3 rounded-2xl border border-line bg-panel-2 p-4">
          <div className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-xs text-muted">To</span>
            <input className="field" list={`lead-mails-${leadId}`} value={f.to} onChange={set("to")} placeholder="client@company.com" />
            <datalist id={`lead-mails-${leadId}`}>
              {emails.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            {!showCc && (
              <button type="button" onClick={() => setShowCc(true)} className="shrink-0 text-xs text-muted hover:text-ink">
                Cc
              </button>
            )}
          </div>
          {showCc && (
            <div className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-xs text-muted">Cc</span>
              <input className="field" value={f.cc} onChange={set("cc")} placeholder="Separate with commas" />
            </div>
          )}
          <div className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-xs text-muted">Subject</span>
            <input className="field" maxLength={300} value={f.subject} onChange={set("subject")} placeholder="e.g. Inloop Media — our proposal" />
          </div>
          <textarea className="field min-h-[180px] resize-y leading-relaxed" value={f.body} onChange={set("body")} maxLength={50000} />
          {files.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {files.map((x, i) => (
                <span key={i} className="flex items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1 text-xs">
                  <Icon name="paperclip" size={12} /> {x.name} <span className="text-muted">{kb(x.size)}</span>
                  <button type="button" onClick={() => setFiles((v) => v.filter((_, j) => j !== i))} className="text-muted hover:text-ink" aria-label="Remove">
                    <Icon name="x" size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              // Copy the picked files first: clearing the input empties its list
              const picked = [...e.target.files];
              e.target.value = "";
              setFiles((v) => [...v, ...picked]);
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-primary" disabled={busy || !f.to.trim() || !f.subject.trim() || !f.body.trim()}>
              {busy ? "Sending…" : "Send"}
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} className="btn-ghost">
              <Icon name="paperclip" size={14} /> Attach
            </button>
            <button type="button" onClick={() => setOpen(false)} className="btn-ghost" disabled={busy}>
              Cancel
            </button>
            <span className={`ml-auto text-xs ${size > MAX ? "text-rose-500" : "text-muted"}`}>{files.length ? `${kb(size)} of 4 MB` : `From ${from}`}</span>
          </div>
          {msg?.error && (
            <p className="text-xs text-rose-500">
              {msg.error} {msg.reconnect && <ConnectGmail className="ml-1 underline">Connect Gmail again</ConnectGmail>}
            </p>
          )}
        </form>
      )}

      {threads.map((t) => (
        <Thread key={t.id} t={t} leadId={leadId} canReply={t.owner === meId} />
      ))}
    </div>
  );
}

/** One email conversation: what we sent and what the client wrote back, oldest first, with a reply box. */
function Thread({ t, leadId, canReply }) {
  const router = useRouter();
  const fileRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  // From Gmail when it can be read; else what the CRM kept of what was sent
  const list = t.messages || t.sent.map((m) => ({ id: m.id, from: m.by, mine: true, at: m.at, text: m.text, files: m.files }));
  const replies = (t.messages || []).filter((m) => !m.mine).length;
  const last = list.at(-1);
  const lastClient = [...(t.messages || [])].reverse().find((m) => !m.mine);
  const size = files.reduce((n, x) => n + x.size, 0);
  const [expanded, setExpanded] = useState(replies > 0 && !last?.mine);

  const reply = async () => {
    if (size > MAX) return setMsg({ error: "Files together can be up to 4 MB." });
    setBusy(true);
    setMsg(null);
    const body = new FormData();
    body.set("to", lastClient?.email || t.to.join(", "));
    body.set("subject", t.subject || "");
    body.set("body", text);
    body.set("thread_id", t.id);
    files.forEach((x) => body.append("files", x));
    const r = await fetch(`/api/leads/${leadId}/email`, { method: "POST", body })
      .then((res) => res.json())
      .catch(() => ({ ok: false, error: "Couldn't reach the CRM — check your internet." }));
    setBusy(false);
    if (!r.ok) return setMsg(r);
    setText("");
    setFiles([]);
    setOpen(false);
    router.refresh();
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-line">
      <button type="button" onClick={() => setExpanded((v) => !v)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-panel-2">
        <Icon name="mail" size={14} className="mt-0.5 shrink-0 text-muted" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-medium">{t.subject}</span>
            {replies > 0 && (
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] ${last && !last.mine ? "bg-brand/15 text-brand" : "bg-panel-2 text-muted"}`}>
                {last && !last.mine ? "↩ New reply" : `${replies} repl${replies === 1 ? "y" : "ies"}`}
              </span>
            )}
          </span>
          <span className="block truncate text-xs text-muted">
            {t.ownerName.split(" ")[0]} → {t.to.join(", ")} · {list.length} mail{list.length === 1 ? "" : "s"}
          </span>
        </span>
        <span className="shrink-0 text-xs text-muted">{last ? when(last.at) : ""}</span>
      </button>
      {expanded && (
        <div className="flex flex-col gap-3 border-t border-line bg-panel-2/40 p-3">
          {!t.messages && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-line px-3 py-2 text-[12px] text-muted">
              {canReply ? (
                <>
                  <span className="flex-1">Connect your Gmail again to see the client&apos;s replies here and reply.</span>
                  <ConnectGmail className="btn-primary btn-sm">Connect Gmail again</ConnectGmail>
                </>
              ) : (
                <span>Replies show once {t.ownerName.split(" ")[0] || "the sender"} connects their Gmail again.</span>
              )}
            </div>
          )}
          <div className="overflow-hidden rounded-xl border border-line bg-panel">
            {list.map((m, i) => (
              <Mail key={m.id} m={m} sender={t.ownerName} to={t.to} startOpen={i === list.length - 1} />
            ))}
          </div>
          {canReply && t.messages && !open && (
            <button onClick={() => setOpen(true)} className="btn-ghost btn-sm self-start">
              <Icon name="back" size={13} /> Reply
            </button>
          )}
          {!canReply && <p className="px-1 text-[11px] text-muted">Only {t.ownerName.split(" ")[0]} can reply — it&apos;s in their Gmail.</p>}
          {open && (
            <div className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-3">
              <p className="text-[11px] text-muted">Reply to {lastClient?.email || t.to.join(", ")}</p>
              <textarea autoFocus className="field min-h-[120px] resize-y leading-relaxed" value={text} onChange={(e) => setText(e.target.value)} maxLength={50000} />
              {files.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {files.map((x, i) => (
                    <span key={i} className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-xs">
                      <Icon name="paperclip" size={12} /> {x.name} <span className="text-muted">{kb(x.size)}</span>
                      <button type="button" onClick={() => setFiles((v) => v.filter((_, j) => j !== i))} className="text-muted hover:text-ink" aria-label="Remove">
                        <Icon name="x" size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <input ref={fileRef} type="file" multiple hidden onChange={(e) => {
                  const picked = [...e.target.files];
                  e.target.value = "";
                  setFiles((v) => [...v, ...picked]);
                }} />
              <div className="flex flex-wrap items-center gap-2">
                <button onClick={reply} className="btn-primary btn-sm" disabled={busy || !text.trim()}>
                  {busy ? "Sending…" : "Send reply"}
                </button>
                <button type="button" onClick={() => fileRef.current?.click()} className="btn-ghost btn-sm">
                  <Icon name="paperclip" size={13} /> Attach
                </button>
                <button type="button" onClick={() => setOpen(false)} className="btn-ghost btn-sm" disabled={busy}>
                  Cancel
                </button>
              </div>
              {msg?.error && (
                <p className="text-xs text-rose-500">
                  {msg.error} {msg.reconnect && <ConnectGmail className="ml-1 underline">Connect Gmail again</ConnectGmail>}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const initials = (n) => (String(n || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("") || "?").toUpperCase();

/** One email in a conversation, laid out like Gmail: sender, address, date, then the message. Older ones fold to one line. */
function Mail({ m, sender, to, startOpen }) {
  const [open, setOpen] = useState(startOpen);
  const name = m.mine ? m.from && !/@/.test(m.from) ? m.from : sender || "You" : m.from;
  const snippet = String(m.text || "").replace(/\s+/g, " ").slice(0, 140);
  return (
    <div className="border-b border-line last:border-b-0">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-panel-2/60">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-[12px] font-semibold ${m.mine ? "bg-brand/15 text-brand" : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"}`}>{initials(name)}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="truncate text-[13.5px] font-semibold">{name}</span>
            {open && m.email && <span className="truncate text-[12px] text-muted">&lt;{m.email}&gt;</span>}
            {!m.mine && <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">Client</span>}
          </span>
          <span className="block truncate text-[12px] text-muted">{open ? `to ${m.mine ? to.join(", ") : "you"}` : snippet}</span>
        </span>
        <span className="shrink-0 pt-0.5 text-[11.5px] text-muted">{when(m.at)}</span>
      </button>
      {open && (
        <div className="px-4 pb-4 pl-16">
          <div className="whitespace-pre-wrap text-[14px] leading-relaxed">{m.text}</div>
          {m.files?.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {m.files.map((n) => (
                <span key={n} className="flex items-center gap-1.5 rounded-lg border border-line bg-panel-2 px-2.5 py-1.5 text-[12px]">
                  <Icon name="paperclip" size={12} /> {n}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
