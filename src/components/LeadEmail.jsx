"use client";
// Email the lead from your own Gmail, right here. Sent emails show below (and on the lead's history).
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import ConnectGmail from "@/components/ConnectGmail";

const MAX = 4 * 1024 * 1024;
const kb = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const when = (d) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function LeadEmail({ leadId, emails, connected, from, sent = [], firstName = "" }) {
  const router = useRouter();
  const fileRef = useRef(null);
  const blank = { to: emails[0] || "", cc: "", subject: "", body: firstName ? `Hi ${firstName},\n\n` : "" };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(blank);
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [showCc, setShowCc] = useState(false);
  const [seen, setSeen] = useState(null);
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
              setFiles((v) => [...v, ...e.target.files]);
              e.target.value = "";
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

      {sent.length > 0 && (
        <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line">
          {sent.map((e) => (
            <li key={e.id} className="px-4 py-3">
              <button type="button" onClick={() => setSeen(seen === e.id ? null : e.id)} className="flex w-full items-start gap-3 text-left">
                <Icon name="mail" size={14} className="mt-0.5 shrink-0 text-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{e.data?.subject}</span>
                  <span className="block truncate text-xs text-muted">
                    {e.actor?.name?.split(" ")[0] || "Someone"} → {(e.data?.to || []).join(", ")}
                    {e.data?.files?.length ? ` · 📎 ${e.data.files.length}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-muted">{when(e.created_at)}</span>
              </button>
              {seen === e.id && (
                <div className="mt-3 rounded-xl bg-panel-2 p-3 text-sm">
                  {e.data?.cc?.length > 0 && <p className="mb-2 text-xs text-muted">Cc: {e.data.cc.join(", ")}</p>}
                  <p className="whitespace-pre-wrap leading-relaxed">{e.data?.body}</p>
                  {e.data?.files?.length > 0 && <p className="mt-2 text-xs text-muted">Attached: {e.data.files.join(", ")}</p>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
