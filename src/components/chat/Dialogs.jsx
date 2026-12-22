"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "@/components/Icon";
import { Avatar } from "@/components/ui";
import { addToChannel, browseChannels, channelOptions, editChannel, joinChannel, leaveChannel, muteChannel, newChannel, peopleForDm, startDm } from "@/app/(crm)/chat/actions";

// Pop-ups for chat: new channel, new message, browse channels, add people, channel settings.

export function Modal({ title, sub, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] grid place-items-center p-4">
      <button aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
      <div className={`pop relative flex max-h-[90svh] w-full flex-col overflow-hidden p-0 ${wide ? "max-w-xl" : "max-w-md"}`}>
        <div className="flex items-start gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold">{title}</h2>
            {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
          </div>
          <button type="button" onClick={onClose} className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted hover:bg-panel-2" aria-label="Close">
            <Icon name="x" size={15} />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 py-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">{children}</div>
      </div>
    </div>,
    document.body
  );
}

function PeoplePicker({ people, value, onChange, placeholder = "Search people" }) {
  const [q, setQ] = useState("");
  const list = people.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  const picked = people.filter((p) => value.includes(p.id));
  return (
    <div>
      {picked.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {picked.map((p) => (
            <button key={p.id} type="button" onClick={() => onChange(value.filter((x) => x !== p.id))} className="flex items-center gap-1.5 rounded-full bg-brand/12 py-0.5 pl-0.5 pr-2 text-[12px] text-brand">
              <Avatar name={p.name} size={20} /> {p.name} <Icon name="x" size={10} />
            </button>
          ))}
        </div>
      )}
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="field" />
      <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-line">
        {list.length === 0 && <p className="px-3 py-3 text-[12.5px] text-muted">Nobody found.</p>}
        {list.map((p) => {
          const on = value.includes(p.id);
          return (
            <button key={p.id} type="button" onClick={() => onChange(on ? value.filter((x) => x !== p.id) : [...value, p.id])} className="flex w-full items-center gap-2.5 border-b border-line px-3 py-2 text-left last:border-0 hover:bg-panel-2">
              <Avatar name={p.name} size={26} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px]">{p.name}</span>
                {p.label && <span className="block truncate text-[11px] text-muted">{p.label}</span>}
              </span>
              <span className={`grid h-5 w-5 place-items-center rounded-md border ${on ? "border-brand bg-brand text-on-brand" : "border-line"}`}>{on && <Icon name="check" size={11} />}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const SCOPES = [
  ["team", "Team talk", "General talk for a team or topic"],
  ["brand", "A brand", "Everything about one client brand"],
  ["project", "A project", "One campaign, shoot or launch"],
  ["department", "A department", "Its people join on their own"],
  ["announce", "Announcements", "Everyone reads, only admins post"],
];

export function NewChannel({ onClose, onDone }) {
  const [opts, setOpts] = useState(null);
  const [f, setF] = useState({ name: "", topic: "", scope: "team", brandId: "", groupId: "", isPrivate: false, memberIds: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    channelOptions().then(setOpts);
  }, []);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Modal title="New channel" sub="Channels are where a team, a brand or a project talks. Admins and co-founders make them." onClose={onClose} wide>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          const r = await newChannel(f);
          setBusy(false);
          if (!r.ok) return setError(r.error);
          onDone(r.id);
        }}
      >
        <div>
          <span className="label">What is it for?</span>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {SCOPES.map(([id, label, note]) => (
              <button key={id} type="button" onClick={() => set("scope", id)} className={`rounded-xl border px-3 py-2 text-left transition ${f.scope === id ? "border-brand bg-brand/10" : "border-line hover:border-brand/40"}`}>
                <span className="block text-[13px] font-medium">{label}</span>
                <span className="block text-[11px] leading-snug text-muted">{note}</span>
              </button>
            ))}
          </div>
        </div>
        {f.scope === "brand" && (
          <div>
            <label className="label" htmlFor="nc-brand">Brand</label>
            <select id="nc-brand" className="field" value={f.brandId} onChange={(e) => (set("brandId", e.target.value), !f.name && set("name", (opts?.brands.find((b) => b.id === e.target.value)?.name || "").toLowerCase()))}>
              <option value="">Pick the brand</option>
              {(opts?.brands || []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {f.scope === "department" && (
          <div>
            <label className="label" htmlFor="nc-group">Department</label>
            <select id="nc-group" className="field" value={f.groupId} onChange={(e) => (set("groupId", e.target.value), !f.name && set("name", (opts?.groups.find((g) => g.id === e.target.value)?.name || "").toLowerCase()))}>
              <option value="">Pick the department</option>
              {(opts?.groups || []).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="label" htmlFor="nc-name">Name</label>
          <div className="flex items-center gap-1 rounded-xl border border-line bg-panel-2 pl-3 focus-within:border-brand/50">
            <span className="text-muted">#</span>
            <input id="nc-name" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. diwali-campaign" className="h-10 min-w-0 flex-1 bg-transparent pr-3 outline-none" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="nc-topic">What it&apos;s about (optional)</label>
          <input id="nc-topic" value={f.topic} onChange={(e) => set("topic", e.target.value)} placeholder="e.g. Shoot plan and edits for the Diwali reels" className="field" />
        </div>
        {f.scope !== "announce" && (
          <label className="flex items-center gap-2.5 text-[13px]">
            <input type="checkbox" checked={f.isPrivate} onChange={(e) => set("isPrivate", e.target.checked)} className="h-4 w-4 accent-[var(--color-brand)]" />
            Private — only people you add can see it
          </label>
        )}
        {f.scope !== "announce" && (
          <div>
            <span className="label">Add people {f.scope === "department" ? "(the department joins on its own)" : ""}</span>
            {opts ? <PeoplePicker people={opts.people} value={f.memberIds} onChange={(v) => set("memberIds", v)} /> : <p className="text-[12.5px] text-muted">Loading…</p>}
          </div>
        )}
        {error && <p className="text-xs text-rose-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-ghost btn-sm">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="btn-primary btn-sm">
            {busy ? "Making…" : "Make channel"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function NewMessage({ onClose, onDone }) {
  const [people, setPeople] = useState(null);
  const [ids, setIds] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    peopleForDm().then((r) => setPeople(r.people || []));
  }, []);
  return (
    <Modal title="New message" sub="Pick one person for a direct message, or a few for a group message." onClose={onClose}>
      {people ? <PeoplePicker people={people} value={ids} onChange={setIds} /> : <p className="text-[12.5px] text-muted">Loading…</p>}
      {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn-ghost btn-sm">
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || !ids.length}
          onClick={async () => {
            setBusy(true);
            const r = await startDm(ids);
            setBusy(false);
            if (!r.ok) return setError(r.error);
            onDone(r.id);
          }}
          className="btn-primary btn-sm"
        >
          {busy ? "Opening…" : ids.length > 1 ? "Start group message" : "Open chat"}
        </button>
      </div>
    </Modal>
  );
}

export function Browse({ onClose, onDone }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState("");
  useEffect(() => {
    browseChannels().then((r) => setList(r.channels || []));
  }, []);
  const shown = (list || []).filter((c) => `${c.name} ${c.topic}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal title="Browse channels" sub="Public channels you're not in yet. Peek in or join." onClose={onClose}>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search channels" className="field" />
      <div className="mt-3 flex flex-col gap-1">
        {list === null && <p className="text-[12.5px] text-muted">Loading…</p>}
        {list && !shown.length && <p className="py-4 text-center text-[12.5px] text-muted">You&apos;re in every channel already.</p>}
        {shown.map((c) => (
          <div key={c.id} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-panel-2 text-muted">{c.is_private ? <Icon name="lock" size={13} /> : "#"}</span>
            <button type="button" onClick={() => onDone(c.id)} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-[13.5px] font-medium">{c.name}</span>
              <span className="block truncate text-[11.5px] text-muted">{[c.topic, `${c.people} ${c.people === 1 ? "person" : "people"}`].filter(Boolean).join(" · ")}</span>
            </button>
            <button
              type="button"
              disabled={busy === c.id}
              onClick={async () => {
                setBusy(c.id);
                const r = await joinChannel(c.id);
                setBusy("");
                if (r.ok) onDone(c.id, true);
              }}
              className="btn-primary btn-sm shrink-0"
            >
              {busy === c.id ? "Joining…" : "Join"}
            </button>
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function AddPeople({ channel, inIt, onClose, onDone }) {
  const [people, setPeople] = useState(null);
  const [ids, setIds] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const already = new Set(inIt.map((p) => p.id));
    (channel.kind === "channel" ? channelOptions().then((r) => r.people) : peopleForDm().then((r) => r.people)).then((list) => setPeople((list || []).filter((p) => !already.has(p.id))));
  }, [channel.kind, inIt]);
  return (
    <Modal title={`Add people to ${channel.kind === "channel" ? `#${channel.name}` : "this chat"}`} onClose={onClose}>
      {people ? <PeoplePicker people={people} value={ids} onChange={setIds} /> : <p className="text-[12.5px] text-muted">Loading…</p>}
      {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn-ghost btn-sm">
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || !ids.length}
          onClick={async () => {
            setBusy(true);
            const r = await addToChannel(channel.id, ids);
            setBusy(false);
            if (!r.ok) return setError(r.error);
            onDone();
          }}
          className="btn-primary btn-sm"
        >
          {busy ? "Adding…" : `Add ${ids.length || ""}`}
        </button>
      </div>
    </Modal>
  );
}

export function ChannelInfo({ data, onClose, onChanged, onLeft, onAdd }) {
  const ch = data.channel;
  const [name, setName] = useState(ch.name);
  const [topic, setTopic] = useState(ch.topic || "");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const run = async (key, fn) => {
    setBusy(key);
    setError("");
    const r = await fn();
    setBusy("");
    if (!r?.ok) return setError(r?.error || "Couldn't do that.");
    return r;
  };
  const isChannel = ch.kind === "channel";
  return (
    <Modal title={isChannel ? `#${ch.name}` : ch.name} sub={isChannel ? ch.topic || "No topic yet" : `${data.people.length} people`} onClose={onClose}>
      <div className="flex flex-col gap-5">
        {isChannel && data.canManage && (
          <div className="flex flex-col gap-3">
            <div>
              <label className="label" htmlFor="ci-name">Name</label>
              <input id="ci-name" value={name} onChange={(e) => setName(e.target.value)} className="field" />
            </div>
            <div>
              <label className="label" htmlFor="ci-topic">What it&apos;s about</label>
              <input id="ci-topic" value={topic} onChange={(e) => setTopic(e.target.value)} className="field" />
            </div>
            <button type="button" disabled={busy === "save"} onClick={async () => (await run("save", () => editChannel(ch.id, { name, topic }))) && onChanged()} className="btn-primary btn-sm self-start">
              {busy === "save" ? "Saving…" : "Save"}
            </button>
          </div>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="label mb-0">People ({data.people.length})</span>
            {((isChannel && data.canManage && !ch.everyone) || ch.kind === "group_dm") && (
              <button type="button" onClick={onAdd} className="text-[12px] font-medium text-brand hover:underline">
                + Add people
              </button>
            )}
          </div>
          <div className="max-h-56 overflow-y-auto rounded-xl border border-line">
            {data.people.map((p) => (
              <div key={p.id} className="flex items-center gap-2.5 border-b border-line px-3 py-2 last:border-0">
                <Avatar name={p.name} size={24} /> <span className="text-[13px]">{p.name}</span>
              </div>
            ))}
          </div>
        </div>

        {data.joined && (
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            <button type="button" onClick={async () => (await run("mute", () => muteChannel(ch.id, !ch.muted))) && onChanged()} className="btn-ghost btn-sm">
              <Icon name="bell" size={13} /> {ch.muted ? "Unmute" : "Mute"}
            </button>
            {isChannel && !ch.auto && (
              <button type="button" onClick={async () => (await run("leave", () => leaveChannel(ch.id))) && onLeft()} className="btn-ghost btn-sm">
                <Icon name="logout" size={13} /> Leave channel
              </button>
            )}
            {isChannel && data.canManage && (
              <button type="button" onClick={async () => (await run("archive", () => editChannel(ch.id, { archived: !ch.archived }))) && (ch.archived ? onChanged() : onLeft())} className="btn-ghost btn-sm text-rose-400">
                <Icon name="trash" size={13} /> {ch.archived ? "Bring back" : "Archive channel"}
              </button>
            )}
          </div>
        )}
        {error && <p className="text-xs text-rose-400">{error}</p>}
      </div>
    </Modal>
  );
}
