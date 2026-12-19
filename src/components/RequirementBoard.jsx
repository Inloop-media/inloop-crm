"use client";
// The list of requirements (click one to see its story and act on it) + the "New requirement" form.
// The receiver can upload files / assets and submit: they go back to the person who asked.
import Link from "next/link";
import Linkify from "@/components/Linkify";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import TaskFilesField from "@/components/TaskFilesField";
import { Avatar } from "@/components/ui";
import { addRequirement, changeRequirement, makeRequirementTask, requirementRefUploadUrl, requirementUploadUrl, seenRequirement } from "@/app/(crm)/requirements/actions";
import { TASK_KINDS } from "@/lib/constants";
import { createClient } from "@/lib/supabase/browser";

const MAX_FILE = 50 * 1024 * 1024;
const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

const GIVE_KINDS = TASK_KINDS.filter((k) => !["shoot", "posting", "calendar"].includes(k.id));

/**
 * "Make it a task": the CBO / manager it was sent to gives it to someone in their team. What was asked and the
 * documents go into the task; once they approve the finished work it comes back here to the person who asked.
 */
function MakeTask({ r, setup }) {
  const [open, setOpen] = useState(false);
  const internal = setup.brands.find((b) => /inloop/i.test(b.name));
  const [f, setF] = useState({ brand_id: internal?.id || setup.brands[0]?.id || "", assignee_id: "", kind: "other", due_at: r.needed_by || "", brief: "" });
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="group flex w-full items-center gap-3 rounded-2xl border border-dashed border-line-strong p-3 text-left transition hover:border-brand hover:bg-brand/[0.04]">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/10 text-brand">
          <Icon name="tasks" size={15} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium">Make it a task</span>
          <span className="block text-[11.5px] text-muted">Give it to someone in your team — once you approve their work, it goes straight back to {first(r.from?.name) || "who asked"}</span>
        </span>
        <Icon name="plus" size={14} className="text-faint group-hover:text-brand" />
      </button>
    );
  const submit = (e) => {
    e.preventDefault();
    setError("");
    start(async () => {
      const res = await makeRequirementTask(r.id, f).catch(() => ({ ok: false, error: "Couldn't make the task — check your internet and try again." }));
      if (!res.ok) return setError(res.error);
      setOpen(false);
    });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-2xl border border-line bg-panel-2/40 p-3.5">
      <p className="text-[13px] font-semibold">Make it a task</p>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-[12px] font-medium text-muted">
          Who does it
          <select className="field text-[13px] text-ink" value={f.assignee_id} onChange={set("assignee_id")} required>
            <option value="">Pick someone…</option>
            {setup.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.open ? ` · ${p.open} open` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-medium text-muted">
          Brand
          <select className="field text-[13px] text-ink" value={f.brand_id} onChange={set("brand_id")} required>
            {setup.brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-medium text-muted">
          Type
          <select className="field text-[13px] text-ink" value={f.kind} onChange={set("kind")}>
            {GIVE_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-medium text-muted">
          Due
          <input type="date" className="field text-[13px] text-ink" value={f.due_at} onChange={set("due_at")} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-[12px] font-medium text-muted">
        Anything to add for them (optional)
        <textarea className="field min-h-[64px] text-[13px] font-normal text-ink" maxLength={4000} value={f.brief} onChange={set("brief")} placeholder="What was asked and the documents go along automatically" />
      </label>
      {error && <p className="text-[12px] text-rose-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost btn-sm">
          Cancel
        </button>
        <button disabled={pending || !f.assignee_id || !f.brand_id} className="btn-primary btn-sm">
          <Icon name="tasks" size={13} /> {pending ? "Giving…" : `Give to ${first(setup.people.find((p) => p.id === f.assignee_id)?.name) || "them"}`}
        </button>
      </div>
    </form>
  );
}

/** Files (and links) sent back on a requirement, with open + download. */
function Delivered({ files = [], links = [] }) {
  return (
    <ul className="mt-1 flex flex-col gap-1">
      {files.map((f) => (
        <li key={f.path} className="flex items-center gap-2 rounded-lg bg-panel-2 px-2.5 py-1.5 text-[12.5px]">
          <Icon name="paperclip" size={13} className="shrink-0 text-muted" />
          <a href={f.href || undefined} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline">
            {f.name}
          </a>
          <span className="shrink-0 text-[10.5px] text-faint">{f.size ? size(f.size) : ""}</span>
          {f.download && (
            <a href={f.download} className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted hover:bg-panel hover:text-ink" title="Download">
              <Icon name="download" size={13} />
            </a>
          )}
        </li>
      ))}
      {links.map((l) => (
        <li key={l} className="flex items-center gap-2 rounded-lg bg-panel-2 px-2.5 py-1.5 text-[12.5px]">
          <Icon name="link" size={13} className="shrink-0 text-muted" />
          <a href={l} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline">
            {l}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Receiver: submit it, with files or a link if there are any — it goes straight back to the requester. */
function Submit({ r, note, onDone }) {
  const input = useRef(null);
  const [files, setFiles] = useState([]);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const add = (list) => {
    const picked = [...list];
    const big = picked.find((f) => f.size > MAX_FILE);
    if (big) setError(`${big.name} is over 50 MB.`);
    setFiles((cur) => [...cur, ...picked.filter((f) => f.size > 0 && f.size <= MAX_FILE)].slice(0, 20));
  };
  const submit = async () => {
    setError("");
    if (link.trim() && !/^https?:\/\//i.test(link.trim())) return setError("That isn't a link — it should start with https://. Write messages in the note box below.");
    try {
      const uploaded = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setBusy(`Uploading ${i + 1} of ${files.length}…`);
        const u = await requirementUploadUrl(r.id, f.name, f.size);
        if (!u.ok) throw new Error(u.error);
        const { error: upErr } = await createClient().storage.from("lead-docs").uploadToSignedUrl(u.path, u.token, f, { contentType: f.type || undefined });
        if (upErr) throw new Error(upErr.message);
        uploaded.push({ path: u.path, name: f.name, size: f.size, type: f.type });
      }
      setBusy("Submitting…");
      const res = await changeRequirement(r.id, { deliver: { files: uploaded, links: link.trim() ? [link.trim()] : [] }, direct: true, ...(note.trim() ? { note } : {}) });
      if (!res.ok) throw new Error(res.error);
      setFiles([]);
      setLink("");
      onDone();
    } catch (e) {
      setError(e.message || "Couldn't upload. Try again.");
    } finally {
      setBusy("");
    }
  };
  return (
    <div
      className="rounded-2xl border border-dashed border-line-strong p-3"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        add(e.dataTransfer.files);
      }}
    >
      <div className="mb-2 text-[12.5px] font-medium">Submit to {first(r.from?.name) || "them"}</div>
      <p className="mb-2 text-[11.5px] text-muted">It goes straight to {first(r.from?.name) || "them"} and is marked done. Files and links are optional.</p>
      {files.length > 0 && (
        <ul className="mb-2 flex flex-col gap-1">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg bg-panel-2 px-2.5 py-1.5 text-[12.5px]">
              <Icon name="paperclip" size={13} className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="shrink-0 text-[10.5px] text-faint">{size(f.size)}</span>
              <button type="button" disabled={!!busy} onClick={() => setFiles(files.filter((_, j) => j !== i))} className="grid h-5 w-5 place-items-center rounded-full text-faint hover:text-rose-400" title="Remove">
                <Icon name="x" size={11} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input ref={input} type="file" multiple hidden onChange={(e) => (add(e.target.files), (e.target.value = ""))} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={!!busy} onClick={() => input.current?.click()} className="btn-ghost btn-sm">
          <Icon name="paperclip" size={13} /> Add files
        </button>
        <input className="field min-w-[180px] flex-1 py-1.5 text-[12.5px]" placeholder="…or paste a link (Drive, Figma)" value={link} onChange={(e) => setLink(e.target.value)} disabled={!!busy} />
        <button type="button" disabled={!!busy} onClick={submit} className="btn-primary btn-sm">
          <Icon name="arrow" size={13} /> {busy || `Submit to ${first(r.from?.name) || "them"}`}
        </button>
      </div>
      {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
    </div>
  );
}

const STATUS = {
  open: { label: "New", color: "#3b82f6" },
  in_progress: { label: "Working on it", color: "#f59e0b" },
  done: { label: "Done", color: "#10b981" },
  rejected: { label: "Can't do", color: "#94a3b8" },
};
const CATEGORIES = [
  ["equipment", "Equipment"],
  ["software", "Software / tool"],
  ["access", "Access / login"],
  ["assets", "Assets / content"],
  ["help", "Help / guidance"],
  ["other", "Other"],
];
const CAT = Object.fromEntries(CATEGORIES);
const PRI = { high: ["High", "#ef4444"], medium: ["Medium", "#f59e0b"], low: ["Low", "#94a3b8"] };
const IST = "Asia/Kolkata";
const dateFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short" });
const dtFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const nowMs = () => Date.now();
function ago(d) {
  const m = Math.round((nowMs() - new Date(d).getTime()) / 60000);
  if (m < 60) return `${Math.max(1, m)}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
}
const first = (n) => String(n || "").split(" ")[0];

function Pill({ status }) {
  const s = STATUS[status] || STATUS.open;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ background: `color-mix(in srgb, ${s.color} 14%, transparent)`, color: s.color }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.color }} />
      {s.label}
    </span>
  );
}

export function NewRequirement({ recipients }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ to_id: recipients[0]?.id || "", title: "", details: "", category: "other", priority: "medium", needed_by: "" });
  const [files, setFiles] = useState([]); // reference documents
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  return (
    <>
      <button onClick={() => setOpen(true)} className="btn-primary btn-sm">
        <Icon name="plus" size={13} /> New requirement
      </button>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center p-4">
          <button aria-label="Close" onClick={() => setOpen(false)} className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
          <form
            className="pop relative flex max-h-[90svh] w-full max-w-lg flex-col gap-3 overflow-y-auto p-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (files.length > 20) return setError("Attach up to 20 documents.");
              start(async () => {
                setError("");
                try {
                  const uploaded = [];
                  for (const [i, file] of files.entries()) {
                    setBusy(`Uploading ${i + 1} of ${files.length}…`);
                    const u = await requirementRefUploadUrl(file.name, file.size);
                    if (!u.ok) return setError(u.error);
                    const { error: upErr } = await createClient().storage.from("lead-docs").uploadToSignedUrl(u.path, u.token, file, { contentType: file.type || undefined });
                    if (upErr) return setError(`"${file.name}" didn't upload: ${upErr.message}`);
                    uploaded.push({ path: u.path, name: file.name, size: file.size, type: file.type });
                  }
                  setBusy("Sending…");
                  const r = await addRequirement({ ...f, files: uploaded });
                  if (!r.ok) return setError(r.error);
                } catch {
                  return setError("Couldn't send — check your internet and try again.");
                } finally {
                  setBusy("");
                }
                setFiles([]);
                setOpen(false);
                setF((v) => ({ ...v, title: "", details: "", needed_by: "" }));
                setError("");
                router.push("/requirements?box=sent");
              });
            }}
          >
            <div>
              <h2 className="text-[15px] font-medium">New requirement</h2>
              <p className="text-xs text-muted">They get a notification, and you can track it here.</p>
            </div>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Send to
              <select className="field" value={f.to_id} onChange={set("to_id")}>
                {recipients.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} — {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              What do you need?
              <input className="field" placeholder="e.g. Adobe After Effects licence" value={f.title} onChange={set("title")} required autoFocus />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Details
              <textarea className="field min-h-[90px]" placeholder="Why you need it, links, anything that helps" value={f.details} onChange={set("details")} />
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-xs text-muted">
                Type
                <select className="field" value={f.category} onChange={set("category")}>
                  {CATEGORIES.map(([id, l]) => (
                    <option key={id} value={id}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                Priority
                <select className="field" value={f.priority} onChange={set("priority")}>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                Needed by
                <input type="date" className="field" value={f.needed_by} onChange={set("needed_by")} />
              </label>
            </div>
            <TaskFilesField files={files} setFiles={setFiles} title="Documents for reference (optional)" what="PDFs, photos, sheets, any document" drop="Drop to attach to this requirement" />
            {error && <p className="text-xs text-rose-400">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="btn-ghost btn-sm">
                Cancel
              </button>
              <button disabled={pending} className="btn-primary btn-sm">
                <Icon name="arrow" size={13} /> {pending ? busy || "Sending…" : "Send"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

function Detail({ r, meId, staff, admin, recipients, names, taskSetup = null, onStatus }) {
  const [note, setNote] = useState("");
  const [forward, setForward] = useState("");
  const [brief, setBrief] = useState(""); // their own brief when passing it on
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const receiver = r.to_id === meId || staff;
  const requester = r.from_id === meId;
  const open = ["open", "in_progress"].includes(r.status);
  const hist = r.history || [];
  const refs = hist.find((h) => h.type === "created")?.files || [];
  // Passed down a chain: whoever passed it to me checks my work before it goes back to the requester
  const passIn = [...hist].reverse().find((h) => h.type === "forward" && h.to === meId);
  const checker = r.to_id === meId && passIn && passIn.by !== r.from_id && passIn.by !== meId ? passIn.by : null;
  // …and when it comes back up to me, I approve it or send it back
  const lastStep = [...hist].reverse().find((h) => ["delivered", "approved", "sent_back", "forward", "status"].includes(h.type));
  const toCheck = open && (r.to_id === meId || admin) && lastStep?.type === "delivered" && lastStep.review && lastStep.for === r.to_id ? lastStep : null;
  const act = (change) =>
    start(async () => {
      // Its new status shows at once (when someone checks it first, "done" isn't done yet)
      const next = change.approve ? "done" : change.status === "done" && checker ? null : change.status;
      if (next) onStatus({ id: r.id, status: next });
      const res = await changeRequirement(r.id, { ...change, ...(note.trim() ? { note } : {}) }).catch(() => ({ ok: false, error: "Couldn't save — check your internet and try again." }));
      if (!res.ok) return setError(res.error);
      setNote("");
      setForward("");
      setBrief("");
      setError("");
    });
  const passTo = recipients.filter((x) => x.id !== r.from_id && x.id !== r.to_id);
  const line = (h) => {
    const who = h.by === meId ? "You" : first(names[h.by]);
    if (h.type === "created") return `${who} asked`;
    if (h.type === "status") return `${who} → ${STATUS[h.status]?.label}`;
    if (h.type === "forward") return `${who} passed it to ${first(names[h.to])}`;
    const what = (h.files || []).length ? `${h.files.length} file${h.files.length > 1 ? "s" : ""}` : (h.links || []).length ? "a link" : "";
    if (h.type === "delivered" && h.review) return `${who} finished${what ? ` and submitted ${what}` : ""} — for ${h.for === meId ? "you" : first(names[h.for])} to check`;
    if (h.type === "delivered") return `${who} submitted ${what || "it"} — done`;
    if (h.type === "approved") return `${who} checked it — sent to ${r.from_id === meId ? "you" : first(names[r.from_id])} · done`;
    if (h.type === "sent_back") return `${who} sent it back to ${h.to === meId ? "you" : first(names[h.to])}`;
    if (h.type === "task") return `${who} made it a task for ${h.to === meId ? "you" : first(names[h.to])} — it comes back here once approved`;
    return `${who} wrote`;
  };
  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3">
      {r.details && <p className="whitespace-pre-wrap break-words text-[13px] text-ink/85"><Linkify text={r.details} /></p>}
      {refs.length > 0 && (
        <div>
          <p className="text-[12px] font-medium text-muted">Documents for reference</p>
          <Delivered files={refs} />
        </div>
      )}
      {hist
        .filter((h) => h.type === "forward" && h.brief)
        .map((h) => (
          <div key={h.at} className="rounded-xl border border-amber-500/30 bg-amber-500/[0.07] px-3 py-2.5">
            <p className="text-[12px] font-medium text-amber-600 dark:text-amber-400">
              {h.by === meId ? "Your brief" : `Brief from ${first(names[h.by])}`} for {h.to === meId ? "you" : first(names[h.to])}
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-[13px]">
              <Linkify text={h.brief} />
            </p>
          </div>
        ))}
      <ol className="flex flex-col gap-1.5">
        {(r.history || []).map((h, i) => (
          <li key={i} className="flex gap-2 text-[12px]">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-faint" />
            <span className="min-w-0 flex-1">
              <span className="text-muted">{line(h)}</span>
              <span className="ml-2 text-[10.5px] text-faint">{dtFmt.format(new Date(h.at))}</span>
              {h.note && <span className="mt-0.5 block whitespace-pre-wrap rounded-lg bg-panel-2 px-2.5 py-1.5 text-[12.5px] text-ink/90">{h.note}</span>}
              {h.type === "delivered" && <Delivered files={h.files} links={h.links} />}
              {h.type === "task" && h.task_id && r.from_id !== meId && (
                <Link href={`/tasks/${h.task_id}`} className="ml-2 inline-flex items-center gap-1 text-[11.5px] font-medium text-brand hover:underline">
                  Open task <Icon name="arrow" size={10} />
                </Link>
              )}
            </span>
          </li>
        ))}
      </ol>
      {toCheck && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand/40 bg-brand/5 p-3">
          <span className="min-w-0 flex-1 text-[12.5px]">
            <b>{first(names[toCheck.by])}</b> finished it{r.to_id !== meId ? ` (waiting on ${first(names[r.to_id])})` : ""} — check the work above, then send it to {first(names[r.from_id])}.
          </span>
          <button disabled={pending} onClick={() => act({ approve: true })} className="btn-primary btn-sm">
            <Icon name="check" size={13} /> Approve &amp; send to {first(names[r.from_id])}
          </button>
          <button disabled={pending || !note.trim()} title={note.trim() ? "" : "Write what to change in the note box"} onClick={() => act({ sendBack: true })} className="btn-ghost btn-sm">
            Send back
          </button>
        </div>
      )}
      {checker && open && !toCheck && (
        <p className="text-[12px] text-muted">Want {first(names[checker])} to check it first? Use “Send to {first(names[checker])} to check” below.</p>
      )}
      {taskSetup && open && !toCheck && (r.to_id === meId || admin) && !hist.some((h) => h.type === "task") && <MakeTask r={r} setup={taskSetup} />}
      {receiver && open && !toCheck && (
        <Submit
          r={r}
          note={note}
          onDone={() => setNote("")}
        />
      )}
      <textarea className="field min-h-[56px] text-[13px]" placeholder={toCheck ? "Note — what to change if you send it back" : receiver ? "Add a note (optional) — e.g. ordered, arriving Friday" : "Add a note"} value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <p className="text-xs text-rose-400">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {receiver && open && r.status === "open" && (
          <button disabled={pending} onClick={() => act({ status: "in_progress" })} className="btn-ghost btn-sm">
            <Icon name="clock" size={13} /> Working on it
          </button>
        )}
        {receiver && open && !toCheck && (
          <button disabled={pending} onClick={() => act({ status: "done" })} className={`${checker ? "btn-ghost" : "btn-primary"} btn-sm`}>
            <Icon name="check" size={13} /> {checker ? `Send to ${first(names[checker])} to check` : "Mark done"}
          </button>
        )}
        {receiver && open && !requester && (
          <button disabled={pending} onClick={() => act({ status: "rejected" })} className="btn-ghost btn-sm">
            Can&apos;t do
          </button>
        )}
        {requester && open && !receiver && (
          <button disabled={pending} onClick={() => act({ status: "rejected" })} className="btn-ghost btn-sm">
            Withdraw
          </button>
        )}
        {!open && (receiver || requester) && (
          <button disabled={pending} onClick={() => act({ status: "open" })} className="btn-ghost btn-sm">
            Reopen
          </button>
        )}
        <button disabled={pending || !note.trim()} onClick={() => act({})} className="btn-ghost btn-sm">
          <Icon name="chat" size={13} /> Send note
        </button>
        {receiver && open && !toCheck && passTo.length > 0 && (
          <span className="ml-auto flex items-center gap-1.5">
            <select className="field w-auto py-1.5 text-[12px]" value={forward} onChange={(e) => setForward(e.target.value)}>
              <option value="">Pass it to…</option>
              {passTo.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label ? `${x.name} · ${x.label}` : x.name}
                </option>
              ))}
            </select>
          </span>
        )}
      </div>
      {forward && receiver && open && !toCheck && (
        <div className="flex flex-col gap-2 rounded-2xl border border-line p-3">
          <label className="flex flex-col gap-1.5 text-[12.5px] font-medium">
            Your brief for {first(passTo.find((x) => x.id === forward)?.name)} (optional)
            <textarea className="field min-h-[84px] text-[13px] font-normal" maxLength={4000} placeholder="What to do, how you want it, links…" value={brief} onChange={(e) => setBrief(e.target.value)} autoFocus />
          </label>
          <p className="text-[11.5px] text-muted">It goes along with what was asked{refs.length ? " and the documents" : ""}. Everyone on this requirement can read it.</p>
          <div className="flex justify-end gap-2">
            <button type="button" disabled={pending} onClick={() => (setForward(""), setBrief(""))} className="btn-ghost btn-sm">
              Cancel
            </button>
            <button type="button" disabled={pending} onClick={() => act({ forward, brief })} className="btn-primary btn-sm">
              <Icon name="arrow" size={13} /> {pending ? "Passing…" : `Pass to ${first(passTo.find((x) => x.id === forward)?.name)}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function RequirementBoard({ items, meId, staff, admin = false, recipients, names, openId, box, show, taskSetup = null }) {
  const [moved, setMoved] = useOptimistic({}, (m, x) => ({ ...m, [x.id]: x.status }));
  const [open, setOpen] = useState(openId || null);
  const [read, setRead] = useState([]); // opened in this tab — their "new" dot goes straight away
  // Opening one marks its replies read, so the sidebar number goes down
  const markRead = (id) => {
    const r = items.find((x) => x.id === id);
    if (!r?.unread || read.includes(id)) return;
    setRead((x) => [...x, id]);
    seenRequirement(id).catch(() => {});
  };
  const toggle = (id) => {
    setOpen(open === id ? null : id);
    if (open !== id) markRead(id);
  };
  // Came here from a notification (?open=…): that one counts as read too
  const fromLink = useRef(openId);
  useEffect(() => {
    const id = fromLink.current;
    fromLink.current = null;
    if (id && items.some((x) => x.id === id && x.unread)) seenRequirement(id).catch(() => {});
  }, [items]);
  const order = { high: 0, medium: 1, low: 2 };
  const sorted = [...items].sort((a, b) => (show === "open" ? order[a.priority] - order[b.priority] : 0) || b.created_at.localeCompare(a.created_at));
  if (!sorted.length)
    return (
      <div className="card px-6 py-12 text-center text-sm text-muted">
        {show === "closed" ? "Nothing closed yet." : box === "inbox" ? "Nothing waiting on you ✓" : "You haven't asked for anything. Use New requirement when you need something."}
      </div>
    );
  return (
    <ul className="rise flex flex-col gap-2">
      {sorted.map((r) => {
        const [pl, pc] = PRI[r.priority] || PRI.medium;
        const other = box === "sent" ? r.to : r.from;
        const late = r.needed_by && ["open", "in_progress"].includes(r.status) && r.needed_by < new Date(nowMs()).toLocaleDateString("en-CA", { timeZone: IST });
        const isOpen = open === r.id;
        return (
          <li key={r.id} className={`card p-4 transition ${isOpen ? "ring-1 ring-brand/40" : ""}`}>
            <button type="button" onClick={() => toggle(r.id)} className="flex w-full items-center gap-3 text-left">
              <Avatar name={other?.name || "?"} size={36} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: pc }} title={`${pl} priority`} />
                  <span className="truncate text-[14px] font-medium">{r.title}</span>
                  {r.unread && !read.includes(r.id) && !(openId === r.id) && <span className="shrink-0 rounded-full bg-brand px-2 py-0.5 text-[10px] font-semibold text-white">New</span>}
                </span>
                <span className="mt-0.5 block truncate text-[12px] text-muted">
                  {box === "all" ? `${first(r.from?.name)} → ${first(r.to?.name)}` : box === "sent" ? `To ${r.to?.name}` : r.passed_on ? `From ${r.from?.name} · you passed it to ${first(r.to?.name)}` : `From ${r.from?.name}`} · {CAT[r.category] || "Other"} · {ago(r.created_at)}
                  {r.needed_by && <span className={late ? "font-medium text-rose-400" : ""}> · needed by {dateFmt.format(new Date(`${r.needed_by}T00:00:00+05:30`))}</span>}
                </span>
              </span>
              {(r.history || []).some((h) => h.type === "delivered") && (
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-400" title="Files sent back">
                  <Icon name="paperclip" size={11} /> {(r.history || []).filter((h) => h.type === "delivered").reduce((n, h) => n + (h.files || []).length + (h.links || []).length, 0)}
                </span>
              )}
              {(r.history || []).find((h) => h.type === "created")?.files?.length > 0 && (
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-panel-2 px-2 py-0.5 text-[11px] text-muted" title="Documents attached for reference">
                  <Icon name="paperclip" size={11} /> {r.history.find((h) => h.type === "created").files.length}
                </span>
              )}
              <Pill status={moved[r.id] || r.status} />
              <Icon name="chevron" size={14} className={`shrink-0 text-faint transition ${isOpen ? "rotate-180" : ""}`} />
            </button>
            {isOpen && <Detail r={r} meId={meId} staff={staff} admin={admin} recipients={recipients} names={names} taskSetup={taskSetup} onStatus={setMoved} />}
          </li>
        );
      })}
    </ul>
  );
}
