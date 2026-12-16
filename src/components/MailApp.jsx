"use client";
// The Mail page's moving parts: write a new email, read a conversation (HTML in a locked frame), reply.
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import ConnectGmail from "@/components/ConnectGmail";

const MAX = 4 * 1024 * 1024;
const kb = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const when = (d) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const initials = (n) => (String(n || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("") || "?").toUpperCase();
const addr = (s) => (String(s || "").match(/<([^>]+)>/)?.[1] || String(s || "")).trim();

async function post(form) {
  return fetch("/api/mail", { method: "POST", body: form })
    .then((r) => r.json())
    .catch(() => ({ ok: false, error: "Couldn't reach the CRM — check your internet." }));
}

function Files({ files, setFiles }) {
  if (!files.length) return null;
  return (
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
  );
}

function Picker({ fileRef, setFiles }) {
  return (
    <input
      ref={fileRef}
      type="file"
      multiple
      hidden
      onChange={(e) => {
        const picked = [...e.target.files];
        e.target.value = "";
        setFiles((v) => [...v, ...picked]);
      }}
    />
  );
}

function Error({ msg }) {
  if (!msg?.error) return null;
  return (
    <p className="text-xs text-rose-500">
      {msg.error} {msg.reconnect && <ConnectGmail className="ml-1 underline">Connect Gmail again</ConnectGmail>}
    </p>
  );
}

/** "Compose": a new email from your Gmail. */
export function Compose({ from }) {
  const router = useRouter();
  const fileRef = useRef(null);
  const blank = { to: "", cc: "", subject: "", body: "" };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(blank);
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  const size = files.reduce((n, x) => n + x.size, 0);
  const send = async (e) => {
    e.preventDefault();
    if (size > MAX) return setMsg({ error: "Files together can be up to 4 MB." });
    setBusy(true);
    const form = new FormData();
    for (const [k, v] of Object.entries(f)) form.set(k, v);
    files.forEach((x) => form.append("files", x));
    const r = await post(form);
    setBusy(false);
    if (!r.ok) return setMsg(r);
    setF(blank);
    setFiles([]);
    setOpen(false);
    setMsg({ done: true });
    router.refresh();
  };
  return (
    <>
      <button onClick={() => (setOpen(true), setMsg(null))} className="btn-primary btn-sm">
        <Icon name="edit" size={13} /> Compose
      </button>
      {msg?.done && !open && <span className="text-xs text-emerald-500">✓ Sent</span>}
      {open && (
        <div className="fixed inset-x-3 bottom-3 z-50 sm:inset-x-auto sm:right-6 sm:w-[560px]">
          <form onSubmit={send} className="flex flex-col gap-2.5 rounded-2xl border border-line bg-panel p-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">New email</p>
              <button type="button" onClick={() => setOpen(false)} className="text-muted hover:text-ink" aria-label="Close">
                <Icon name="x" size={16} />
              </button>
            </div>
            <input className="field" placeholder="To" value={f.to} onChange={set("to")} autoFocus />
            <input className="field" placeholder="Cc (optional)" value={f.cc} onChange={set("cc")} />
            <input className="field" placeholder="Subject" maxLength={300} value={f.subject} onChange={set("subject")} />
            <textarea className="field min-h-[200px] resize-y leading-relaxed" value={f.body} onChange={set("body")} maxLength={50000} />
            <Files files={files} setFiles={setFiles} />
            <Picker fileRef={fileRef} setFiles={setFiles} />
            <div className="flex items-center gap-2">
              <button className="btn-primary" disabled={busy || !f.to.trim() || !f.subject.trim() || !f.body.trim()}>
                {busy ? "Sending…" : "Send"}
              </button>
              <button type="button" onClick={() => fileRef.current?.click()} className="btn-ghost">
                <Icon name="paperclip" size={14} /> Attach
              </button>
              <span className={`ml-auto text-xs ${size > MAX ? "text-rose-500" : "text-muted"}`}>{files.length ? `${kb(size)} of 4 MB` : `From ${from}`}</span>
            </div>
            <Error msg={msg} />
          </form>
        </div>
      )}
    </>
  );
}

/** The email itself: HTML mails in a frame that can't run scripts; plain ones as text. */
function Body({ m }) {
  const [h, setH] = useState(240);
  const fit = (el) => {
    try {
      const want = Math.min(4000, el.contentDocument.body.scrollHeight + 28);
      if (want > 40 && Math.abs(want - h) > 4) setH(want);
    } catch {}
  };
  if (!m.html) return <div className="whitespace-pre-wrap text-[14px] leading-relaxed">{m.text}</div>;
  const doc = `<!doctype html><html><head><base target="_blank"><meta name="color-scheme" content="light"><style>body{margin:0;padding:12px;font-family:Arial,sans-serif;font-size:14px;color:#111;background:#fff;word-wrap:break-word}img{max-width:100%;height:auto}</style></head><body>${m.html}</body></html>`;
  return (
    <iframe
      title="Email"
      sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin"
      srcDoc={doc}
      className="w-full rounded-xl border border-line bg-white"
      style={{ height: h }}
      onLoad={(e) => fit(e.currentTarget)}
      ref={(el) => {
        // The frame may finish loading before React listens for it
        if (el && el.contentDocument?.readyState === "complete") fit(el);
      }}
    />
  );
}

function Message({ m, startOpen }) {
  const [open, setOpen] = useState(startOpen);
  const snippet = String(m.text || "").replace(/\s+/g, " ").slice(0, 140);
  return (
    <div className="border-b border-line last:border-b-0">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-panel-2/60">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-[12px] font-semibold ${m.mine ? "bg-brand/15 text-brand" : "bg-sky-500/15 text-sky-500"}`}>{initials(m.from)}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="truncate text-[13.5px] font-semibold">{m.mine ? "You" : m.from}</span>
            {open && m.email && <span className="truncate text-[12px] text-muted">&lt;{m.email}&gt;</span>}
          </span>
          <span className="block truncate text-[12px] text-muted">{open ? `to ${m.to || "you"}${m.cc ? ` · cc ${m.cc}` : ""}` : snippet}</span>
        </span>
        <span className="shrink-0 pt-0.5 text-[11.5px] text-muted">{when(m.at)}</span>
      </button>
      {open && (
        <div className="px-4 pb-4 sm:pl-16">
          <Body m={m} />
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

/** One conversation with a reply box at the bottom. */
export function ThreadView({ id, messages }) {
  const router = useRouter();
  const fileRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [text, setText] = useState("");
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const lastIn = [...messages].reverse().find((m) => !m.mine);
  const last = messages.at(-1);
  // Reply goes to whoever wrote last (or, on your own thread, the people you wrote to)
  const replyTo = lastIn ? lastIn.email : addr(last?.to);
  const size = files.reduce((n, x) => n + x.size, 0);
  const reply = async () => {
    if (size > MAX) return setMsg({ error: "Files together can be up to 4 MB." });
    setBusy(true);
    const form = new FormData();
    form.set("to", all && lastIn ? [lastIn.email, lastIn.to, lastIn.cc].filter(Boolean).join(", ") : replyTo);
    form.set("body", text);
    form.set("thread_id", id);
    files.forEach((x) => form.append("files", x));
    const r = await post(form);
    setBusy(false);
    if (!r.ok) return setMsg(r);
    setText("");
    setFiles([]);
    setOpen(false);
    setMsg(null);
    router.refresh();
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-2xl border border-line bg-panel">
        {messages.map((m, i) => (
          <Message key={m.id} m={m} startOpen={i === messages.length - 1} />
        ))}
      </div>
      {!open ? (
        <div className="flex gap-2">
          <button onClick={() => (setAll(false), setOpen(true))} className="btn-ghost btn-sm">
            <Icon name="back" size={13} /> Reply
          </button>
          {lastIn && (lastIn.cc || String(lastIn.to).includes(",")) && (
            <button onClick={() => (setAll(true), setOpen(true))} className="btn-ghost btn-sm">
              Reply all
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-3">
          <p className="text-[11px] text-muted">{all ? "Reply to everyone" : `Reply to ${replyTo}`}</p>
          <textarea autoFocus className="field min-h-[140px] resize-y leading-relaxed" value={text} onChange={(e) => setText(e.target.value)} maxLength={50000} />
          <Files files={files} setFiles={setFiles} />
          <Picker fileRef={fileRef} setFiles={setFiles} />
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
          <Error msg={msg} />
        </div>
      )}
    </div>
  );
}
