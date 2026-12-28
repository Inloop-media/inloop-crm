"use client";

import { MAX_FILE, MAX_FILE_MB } from "@/lib/fileLimit";
import { useEffect, useRef, useState } from "react";
import Icon from "@/components/Icon";
import { Avatar } from "@/components/ui";
import { putFile } from "@/lib/putFile";
import { ALL } from "@/lib/mentionAll";
import { editChat, findTasks } from "@/app/(crm)/chat/actions";

// The message box: text with @mentions (type @ and pick someone), files (button, paste or drop), a task
// card ("Share a task"), Enter to send, Shift+Enter for a new line. Also edits a message in place.

const MAX = MAX_FILE;

/** Files and messages: a plain request, so it still finishes if you open another chat meanwhile (see api/chat). */
async function post(body) {
  const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!r) return { ok: false, error: "No internet. Try again." };
  return (await r.json().catch(() => null)) || { ok: false, error: "Couldn't send. Reload the page and try again." };
}

function TaskPicker({ onPick, onClose }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState(null);
  useEffect(() => {
    let stop = false;
    const t = setTimeout(() => findTasks(q).then((r) => !stop && setList(r.tasks || [])), q ? 250 : 0);
    return () => ((stop = true), clearTimeout(t));
  }, [q]);
  return (
    <div className="absolute bottom-full left-0 right-0 z-20 mb-2 rounded-xl border border-line bg-panel p-2 shadow-xl">
      <div className="flex items-center gap-2 px-1 pb-2">
        <Icon name="tasks" size={14} className="text-brand" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && onClose()} placeholder="Find a task by its title" className="field h-9 flex-1" />
        <button type="button" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-panel-2" aria-label="Close">
          <Icon name="x" size={14} />
        </button>
      </div>
      <div className="max-h-64 overflow-y-auto">
        {list === null && <p className="px-2 py-3 text-[12.5px] text-muted">Loading…</p>}
        {list?.length === 0 && <p className="px-2 py-3 text-[12.5px] text-muted">No tasks found.</p>}
        {(list || []).map((t) => (
          <button key={t.id} type="button" onClick={() => onPick(t)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-panel-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{t.title}</span>
              <span className="block truncate text-[11.5px] text-muted">{t.brand}</span>
            </span>
            <span className="shrink-0 text-[11px] text-faint">{t.status.replace(/_/g, " ")}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * channelId · parentId (thread) · people [{ id, name }] for @mentions · placeholder · blocked (why you can't post)
 * editing (message being edited) · onDoneEdit() · onSent()
 */
export default function Composer({ channelId, parentId = null, people, meId, placeholder, blocked = "", editing = null, onDoneEdit, onSent, autoFocus = false, canShareTasks = true }) {
  const input = useRef(null);
  const fileInput = useRef(null);
  const [text, setText] = useState("");
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [tag, setTag] = useState(null); // { q, start, active }
  const [picking, setPicking] = useState(false);
  const [drag, setDrag] = useState(false);

  // Start editing: put the old text in the box
  const [editId, setEditId] = useState(null);
  if ((editing?.id || null) !== editId) {
    setEditId(editing?.id || null);
    setText(editing ? editing.body || "" : "");
    setFiles([]);
    setError("");
  }
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    if (editing) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, [editing, text]);

  const others = (people || []).filter((p) => p.id !== meId);
  // "@all" comes first, wherever there is more than one other person
  const everyone = others.length > 1 && tag && ALL.startsWith(tag.q.toLowerCase()) ? [{ id: ALL, name: ALL }] : [];
  const matches = tag ? [...everyone, ...others.filter((p) => p.name.toLowerCase().includes(tag.q.toLowerCase())).slice(0, 6)] : [];

  const addFiles = (list) => {
    const all = [...(list || [])];
    const picked = all.filter((f) => f.size > 0);
    const big = picked.find((f) => f.size > MAX);
    const empty = all.find((f) => !f.size);
    setError(big ? `${big.name} is over ${MAX_FILE_MB} MB. Share it as a Google Drive link instead.` : empty ? `${empty.name || "That file"} is empty or not downloaded on this device yet. Open it once, then attach it.` : "");
    setFiles((cur) => [...cur, ...picked.filter((f) => f.size <= MAX).map((file) => ({ file, name: file.name || "pasted-image.png", size: file.size, type: file.type, preview: /^image\//.test(file.type) ? URL.createObjectURL(file) : "" }))].slice(0, 10));
    input.current?.focus();
  };

  const onType = (value, caret) => {
    setText(value);
    const before = value.slice(0, caret);
    const at = before.match(/(^|\s)@([^\s@]{0,30})$/);
    setTag(at ? { q: at[2], start: caret - at[2].length - 1, active: 0 } : null);
  };
  const pickPerson = (p) => {
    const el = input.current;
    const caret = el?.selectionStart ?? text.length;
    const next = `${text.slice(0, tag.start)}@${p.name} ${text.slice(caret)}`;
    setText(next);
    setTag(null);
    setTimeout(() => {
      const pos = tag.start + p.name.length + 2;
      el?.focus();
      el?.setSelectionRange(pos, pos);
    }, 0);
  };

  const mentionIds = (body) => others.filter((p) => body.includes(`@${p.name}`)).map((p) => p.id);

  const submit = async (task = null) => {
    const body = text.trim();
    if (busy) return;
    if (editing) {
      setBusy("Saving…");
      const r = await editChat(editing.id, body).catch(() => null);
      setBusy("");
      if (!r?.ok) return setError(r?.error || "Couldn't save. Try again.");
      setText("");
      onDoneEdit?.();
      return;
    }
    if (!body && !files.length && !task) return;
    const outgoing = files;
    setBusy(outgoing.length ? "Uploading…" : "Sending…");
    setError("");
    setText("");
    setFiles([]);
    try {
      const sent = [];
      for (const [i, f] of outgoing.entries()) {
        setBusy(outgoing.length > 1 ? `Uploading ${i + 1} of ${outgoing.length}…` : `Uploading ${f.name}…`);
        const u = await post({ op: "upload", channelId, name: f.name, size: f.size });
        if (!u.ok) throw new Error(u.error);
        const { error: upErr } = await putFile(u, f.file, undefined, (p) => setBusy(`Uploading ${outgoing.length > 1 ? `${i + 1} of ${outgoing.length}` : f.name}… ${p}%`));
        if (upErr) throw new Error(upErr.message);
        sent.push({ path: u.path, name: f.name, size: f.size, type: f.type });
      }
      const r = await post({ op: "send", channelId, input: { body, attachments: sent, parentId, taskId: task?.id || null, mentions: mentionIds(body) } });
      if (!r.ok) throw new Error(r.error);
      onSent?.(r.id);
    } catch (e) {
      setError(e.message || "Couldn't send. Try again.");
      setText(body);
      setFiles(outgoing);
    } finally {
      setBusy("");
    }
  };

  if (blocked)
    return (
      <div className="border-t border-line px-4 py-3">
        <div className="rounded-xl bg-panel-2 px-4 py-3 text-center text-[13px] text-muted">{blocked}</div>
      </div>
    );

  return (
    <div
      className={`relative border-t border-line px-3 pb-[calc(env(safe-area-inset-bottom)+10px)] pt-2.5 md:pb-2.5 ${drag ? "bg-brand/5" : ""}`}
      onDragOver={(e) => (e.preventDefault(), setDrag(true))}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => (e.preventDefault(), setDrag(false), addFiles(e.dataTransfer?.files))}
    >
      {editing && (
        <div className="mb-2 flex items-center gap-2 rounded-lg bg-brand/10 px-3 py-1.5 text-[12px] text-brand">
          <Icon name="edit" size={12} /> Editing your message
          <button type="button" onClick={() => (setText(""), onDoneEdit?.())} className="ml-auto font-medium hover:underline">
            Cancel
          </button>
        </div>
      )}
      {files.length > 0 && (
        <div className="mb-2 flex gap-2 overflow-x-auto">
          {files.map((f, i) => (
            <div key={i} className="relative shrink-0">
              {f.preview ? (
                // eslint-disable-next-line @next/next/no-img-element -- local preview
                <img src={f.preview} alt={f.name} className="h-16 w-16 rounded-lg object-cover" />
              ) : (
                <div className="flex h-16 w-28 items-end rounded-lg bg-panel-2 p-2 text-[11px] leading-tight">
                  <span className="line-clamp-2">{f.name}</span>
                </div>
              )}
              <button type="button" onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))} className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-ink text-panel shadow" aria-label={`Remove ${f.name}`}>
                <Icon name="x" size={10} />
              </button>
            </div>
          ))}
        </div>
      )}

      {tag && matches.length > 0 && (
        <div className="absolute bottom-full left-3 z-20 mb-1 w-64 rounded-xl border border-line bg-panel p-1 shadow-xl">
          <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-faint">Mention someone</div>
          {matches.map((p, i) => (
            <button key={p.id} type="button" onMouseDown={(e) => (e.preventDefault(), pickPerson(p))} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] ${i === tag.active ? "bg-panel-2" : "hover:bg-panel-2"}`}>
              {p.id === ALL ? (
                <>
                  <span className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full bg-brand/15 text-brand">
                    <Icon name="team" size={12} />
                  </span>
                  <span className="font-medium">@all</span>
                  <span className="text-[11.5px] text-muted">everyone here</span>
                </>
              ) : (
                <>
                  <Avatar name={p.name} size={22} /> {p.name}
                </>
              )}
            </button>
          ))}
        </div>
      )}
      {picking && (
        <TaskPicker
          onClose={() => setPicking(false)}
          onPick={(t) => {
            setPicking(false);
            submit(t);
          }}
        />
      )}

      <div className="rounded-xl border border-line bg-panel-2/60 focus-within:border-brand/50">
        <textarea
          ref={input}
          rows={1}
          autoFocus={autoFocus}
          value={text}
          placeholder={placeholder}
          onChange={(e) => onType(e.target.value, e.target.selectionStart)}
          onPaste={(e) => {
            const pasted = [...(e.clipboardData?.files || [])];
            if (pasted.length && !editing) (e.preventDefault(), addFiles(pasted));
          }}
          onKeyDown={(e) => {
            if (tag && matches.length) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const n = (tag.active + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
                return setTag({ ...tag, active: n });
              }
              if (e.key === "Enter" || e.key === "Tab") return (e.preventDefault(), pickPerson(matches[tag.active]));
              if (e.key === "Escape") return setTag(null);
            }
            if (e.key === "Escape" && editing) return (setText(""), onDoneEdit?.());
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !window.matchMedia("(hover: none)").matches) {
              e.preventDefault();
              submit();
            }
          }}
          className="block max-h-[200px] min-h-[44px] w-full resize-none bg-transparent px-3.5 py-3 text-[14.5px] leading-snug outline-none placeholder:text-faint"
        />
        <div className="flex items-center gap-1 px-1.5 pb-1.5">
          <input ref={fileInput} type="file" multiple className="hidden" onChange={(e) => (addFiles(e.target.files), (e.target.value = ""))} />
          {!editing && (
            <>
              <button type="button" onClick={() => fileInput.current?.click()} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-panel hover:text-ink" title="Attach files" aria-label="Attach files">
                <Icon name="paperclip" size={15} />
              </button>
              <button
                type="button"
                onClick={() => {
                  const el = input.current;
                  const pos = el?.selectionStart ?? text.length;
                  const pre = pos && !/\s$/.test(text.slice(0, pos)) ? " @" : "@";
                  onType(text.slice(0, pos) + pre + text.slice(pos), pos + pre.length);
                  setTimeout(() => (el?.focus(), el?.setSelectionRange(pos + pre.length, pos + pre.length)), 0);
                }}
                className="grid h-8 w-8 place-items-center rounded-md text-[15px] font-semibold text-muted hover:bg-panel hover:text-ink"
                title="Mention someone"
                aria-label="Mention someone"
              >
                @
              </button>
              {canShareTasks && (
                <button type="button" onClick={() => setPicking((p) => !p)} className="flex h-8 items-center gap-1 rounded-md px-2 text-[12px] text-muted hover:bg-panel hover:text-ink" title="Share a task">
                  <Icon name="tasks" size={14} /> <span className="hidden sm:inline">Task</span>
                </button>
              )}
            </>
          )}
          <span className="ml-auto hidden text-[10.5px] text-faint sm:inline">{editing ? "Enter to save · Esc to cancel" : "Enter to send · Shift+Enter new line"}</span>
          <button
            type="button"
            onClick={() => submit()}
            disabled={Boolean(busy) || (!editing && !text.trim() && !files.length)}
            className="ml-1 grid h-8 w-8 place-items-center rounded-md bg-brand text-on-brand transition hover:bg-brand-strong disabled:opacity-35"
            aria-label={editing ? "Save" : "Send"}
          >
            {editing ? (
              <Icon name="check" size={14} />
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z" />
              </svg>
            )}
          </button>
        </div>
      </div>
      {(busy || error) && <div className={`px-1 pt-1 text-[11px] ${error ? "text-rose-400" : "text-muted"}`}>{error || busy}</div>}
    </div>
  );
}
