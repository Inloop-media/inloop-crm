"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import ImageViewer from "@/components/ImageViewer";
import { Avatar } from "@/components/ui";
import { createClient } from "@/lib/supabase/browser";
import Message, { dayKey, dayLabel, shortTime } from "@/components/chat/Message";
import Composer from "@/components/chat/Composer";
import { AddPeople, Browse, ChannelInfo, NewChannel, NewMessage } from "@/components/chat/Dialogs";
import { deleteChat, doneReminder, joinChannel, loadChannel, loadPins, loadReminders, loadSidebar, loadThread, pinChat, reactChat, readChannel, remindChat, searchChat } from "@/app/(crm)/chat/actions";

// Chat: LOOP's own Slack. Left: channels and direct messages with unread counts. Middle: the conversation.
// Right: a thread, pinned messages, search or reminders. Phones show one of the three at a time.
// Live: Realtime broadcast on `chat-{myId}` says which channel changed; a slow poll is the safety net.

const POLL_MS = 30000;

function SideItem({ c, active, onOpen }) {
  const bold = c.unread > 0 && !c.muted;
  return (
    <button
      type="button"
      onClick={() => onOpen(c.id)}
      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] transition ${active ? "bg-brand/15 text-ink" : bold ? "text-ink hover:bg-panel-2" : "text-muted hover:bg-panel-2 hover:text-ink"}`}
    >
      {c.kind === "channel" ? (
        <span className="grid w-4 shrink-0 place-items-center text-[14px] text-faint">{c.scope === "announce" ? <Icon name="speaker" size={13} /> : c.is_private ? <Icon name="lock" size={12} /> : "#"}</span>
      ) : (
        <Avatar name={c.people[0]?.name || c.name} size={20} />
      )}
      <span className={`min-w-0 flex-1 truncate ${bold ? "font-semibold" : ""} ${c.muted ? "opacity-60" : ""}`}>{c.name}</span>
      {c.mentions > 0 ? (
        <span className="rounded-full bg-amber-400 px-1.5 text-[10px] font-bold leading-[17px] text-black">@{c.mentions}</span>
      ) : bold ? (
        <span className="min-w-[18px] rounded-full bg-brand px-1 text-center text-[10px] font-semibold leading-[18px] text-white">{c.unread > 99 ? "99+" : c.unread}</span>
      ) : null}
    </button>
  );
}

function Section({ title, action, children }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="mt-4">
      <div className="flex items-center px-2.5 pb-1">
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex flex-1 items-center gap-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-faint hover:text-muted">
          <Icon name="chevron" size={10} className={open ? "" : "-rotate-90"} /> {title}
        </button>
        {action}
      </div>
      {open && <div className="flex flex-col gap-px">{children}</div>}
    </div>
  );
}

function PanelHead({ title, sub, onClose }) {
  return (
    <div className="flex items-center gap-2 border-b border-line px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14.5px] font-semibold">{title}</div>
        {sub && <div className="truncate text-[11.5px] text-muted">{sub}</div>}
      </div>
      <button type="button" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-panel-2" aria-label="Close">
        <Icon name="x" size={15} />
      </button>
    </div>
  );
}

export default function ChatApp({ me, initialSide, initialChannel, startOnList = false, threadId: startThread, focusId }) {
  const router = useRouter();
  const [side, setSide] = useState(initialSide);
  const [activeId, setActiveId] = useState(initialChannel?.channel.id || "");
  const [data, setData] = useState(initialChannel);
  const [loading, setLoading] = useState(false);
  const [mobileView, setMobileView] = useState(initialChannel && !startOnList ? "chat" : "list"); // list | chat | panel
  const [panel, setPanel] = useState(startThread ? "thread" : ""); // thread | pins | search | reminders
  const [threadId, setThreadId] = useState(startThread || "");
  const [thread, setThread] = useState(null);
  const [pins, setPins] = useState(null);
  const [rems, setRems] = useState(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState(null);
  const [modal, setModal] = useState("");
  const [editing, setEditing] = useState(null);
  const [flash, setFlash] = useState(focusId || "");
  const [lightbox, setLightbox] = useState(null);
  const [error, setError] = useState("");
  const scroller = useRef(null);
  const atBottom = useRef(true);
  // channel id → last_read_at when it was opened (for the "New" line)
  const [readMarks, setReadMarks] = useState(initialChannel ? { [initialChannel.channel.id]: initialChannel.channel.last_read_at } : {});
  const activeRef = useRef(activeId);
  const threadRef = useRef(threadId);
  useEffect(() => {
    activeRef.current = activeId;
    threadRef.current = threadId;
  }, [activeId, threadId]);

  const refreshSide = useCallback(async () => {
    const s = await loadSidebar().catch(() => null);
    if (s?.ok) setSide(s);
  }, []);

  const refreshChannel = useCallback(async (id = activeRef.current) => {
    if (!id) return;
    const seen = !document.hidden;
    const r = await loadChannel(id, seen).catch(() => null);
    if (seen && r?.joined) refreshSide();
    if (activeRef.current !== id) return;
    if (r?.ok) {
      setData(r);
      setError("");
    } else if (r) setError(r.error);
  }, [refreshSide]);

  const refreshThread = useCallback(async (id = threadRef.current) => {
    if (!id) return;
    const r = await loadThread(id).catch(() => null);
    if (threadRef.current === id && r?.ok) setThread(r);
  }, []);

  const open = useCallback(
    async (id, { keepPanel = false } = {}) => {
      if (!id) return;
      setActiveId(id);
      activeRef.current = id;
      setMobileView("chat");
      setEditing(null);
      if (!keepPanel && (panel === "thread" || panel === "pins")) setPanel("");
      setLoading(true);
      const r = await loadChannel(id, true).catch(() => null);
      if (r?.joined) refreshSide();
      if (activeRef.current !== id) return;
      setLoading(false);
      if (!r?.ok) return setError(r?.error || "Couldn't open that.");
      setReadMarks((cur) => (id in cur ? cur : { ...cur, [id]: r.channel.last_read_at }));
      setData(r);
      setError("");
      atBottom.current = true;
      // Last, on its own: Next drops server calls made in the same moment as an address change
      setTimeout(() => activeRef.current === id && window.location.pathname === "/chat" && window.history.replaceState(null, "", `/chat?c=${id}`), 0);
    },
    [panel, refreshSide]
  );

  // The menu's Chat number follows what's read here, without reloading the page
  useEffect(() => {
    const n = [...side.channels, ...side.dms].filter((c) => !c.muted || c.mentions).reduce((sum, c) => sum + c.unread, 0) + (side.reminders?.due || 0);
    window.dispatchEvent(new CustomEvent("chat-unread", { detail: n }));
  }, [side]);

  // First load: mark the open channel read; open a thread from a notification
  useEffect(() => {
    if (initialChannel?.joined) readChannel(initialChannel.channel.id).then(refreshSide);
    if (startThread) refreshThread(startThread);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);

  // Live
  useEffect(() => {
    const sb = createClient();
    let live = false;
    const ch = sb.channel(`chat-${me.id}`);
    ch.on("broadcast", { event: "msg" }, ({ payload }) => {
      refreshSide();
      if (payload?.c && payload.c === activeRef.current) refreshChannel();
      if (payload?.t && payload.t === threadRef.current) refreshThread();
    }).subscribe((status) => (live = status === "SUBSCRIBED"));
    // Safety net only: while the live channel is up, new messages arrive through it
    const poll = setInterval(() => {
      if (document.hidden || live) return;
      refreshSide();
      refreshChannel();
      refreshThread();
    }, POLL_MS);
    const back = () => !document.hidden && (refreshSide(), refreshChannel());
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(poll);
      document.removeEventListener("visibilitychange", back);
      sb.removeChannel(ch);
    };
  }, [me.id, refreshSide, refreshChannel, refreshThread]);

  // Keep the newest message in view (unless you scrolled up to read)
  const count = data?.messages.length || 0;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (flash) {
      const t = document.getElementById(`msg-${flash}`);
      if (t) {
        t.scrollIntoView({ block: "center" });
        const timer = setTimeout(() => setFlash(""), 2500);
        return () => clearTimeout(timer);
      }
    }
    if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [count, activeId, flash]);

  const openThread = (m) => {
    setThreadId(m.id);
    threadRef.current = m.id;
    setThread(null);
    setPanel("thread");
    setMobileView("panel");
    refreshThread(m.id);
  };
  const closePanel = () => {
    setPanel("");
    setThreadId("");
    threadRef.current = "";
    setMobileView(activeId ? "chat" : "list");
  };
  const showPanel = async (name) => {
    if (panel === name) return closePanel();
    setPanel(name);
    setMobileView("panel");
    if (name === "pins") {
      setPins(null);
      const r = await loadPins(activeId);
      setPins(r.ok ? r.messages : []);
    }
    if (name === "reminders") {
      setRems(null);
      const r = await loadReminders();
      setRems(r.reminders || []);
    }
    if (name === "search") setHits(null);
  };

  const afterChange = () => (refreshChannel(), threadRef.current && refreshThread(), panel === "pins" && loadPins(activeId).then((r) => setPins(r.messages || [])));
  const act = {
    react: async (m, e) => (await reactChat(m.id, e)).ok && afterChange(),
    reply: openThread,
    pin: async (m) => (await pinChat(m.id)).ok && afterChange(),
    remind: async (m, when) => {
      const r = await remindChat(m.id, when.toISOString());
      if (!r.ok) return setError(r.error);
      afterChange();
      refreshSide();
    },
    edit: (m) => setEditing(m),
    del: async (m) => {
      if (!window.confirm("Delete this message? Everyone will see “This message was deleted”.")) return;
      const r = await deleteChat(m.id);
      if (!r.ok) return setError(r.error);
      afterChange();
    },
    openImage: setLightbox,
  };

  const jumpTo = async (hit) => {
    if (hit.parent_id) {
      if (hit.channel_id !== activeId) await open(hit.channel_id, { keepPanel: true });
      openThread({ id: hit.parent_id });
      return;
    }
    if (hit.channel_id !== activeId) await open(hit.channel_id, { keepPanel: true });
    setFlash(hit.id);
    setMobileView("chat");
  };

  const ch = data?.channel;
  const people = data?.people || [];
  const newLine = ch ? readMarks[ch.id] : null;
  const firstNew = newLine && data ? data.messages.find((m) => m.created_at > newLine && m.author_id !== me.id && !m.deleted_at)?.id : null;
  const blocked = !data
    ? ""
    : ch.archived
      ? "This channel is archived."
      : !data.joined
        ? "join"
        : !data.canPost
          ? "Only admins and co-founders post here. You can react and reply in threads."
          : "";
  const due = side.reminders?.due || 0;

  return (
    <div className="rise card grid h-[calc(100svh-150px)] min-h-[540px] grid-cols-[minmax(0,1fr)] overflow-hidden p-0 md:h-full md:min-h-[420px] md:grid-cols-[260px_minmax(0,1fr)]">
      {/* ── Sidebar ── */}
      <aside className={`min-h-0 flex-col border-line bg-panel-2/30 md:flex md:border-r ${mobileView === "list" ? "flex" : "hidden"}`}>
        <div className="border-b border-line px-3 py-3">
          <div className="flex items-center justify-between px-1">
            <h1 className="text-[17px] font-semibold tracking-tight">Chat</h1>
            <button type="button" onClick={() => setModal("newDm")} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-panel-2 hover:text-ink" title="New message" aria-label="New message">
              <Icon name="edit" size={15} />
            </button>
          </div>
          <button type="button" onClick={() => showPanel("search")} className="mt-2 flex w-full items-center gap-2 rounded-lg bg-panel-2 px-3 py-2 text-[13px] text-faint hover:text-muted">
            <Icon name="search" size={13} /> Search messages
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          <button type="button" onClick={() => showPanel("reminders")} className={`mt-2 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13.5px] ${panel === "reminders" ? "bg-brand/15 text-ink" : "text-muted hover:bg-panel-2 hover:text-ink"}`}>
            <Icon name="clock" size={14} /> <span className="flex-1 text-left">Reminders</span>
            {due > 0 && <span className="rounded-full bg-sky-500 px-1.5 text-[10px] font-semibold leading-[17px] text-white">{due}</span>}
          </button>
          <Section
            title="Channels"
            action={
              <span className="flex gap-0.5">
                <button type="button" onClick={() => setModal("browse")} className="grid h-6 w-6 place-items-center rounded text-faint hover:bg-panel-2 hover:text-ink" title="Browse channels" aria-label="Browse channels">
                  <Icon name="search" size={11} />
                </button>
                {side.canCreate && (
                  <button type="button" onClick={() => setModal("newChannel")} className="grid h-6 w-6 place-items-center rounded text-faint hover:bg-panel-2 hover:text-ink" title="New channel" aria-label="New channel">
                    <Icon name="plus" size={12} />
                  </button>
                )}
              </span>
            }
          >
            {side.channels.map((c) => (
              <SideItem key={c.id} c={c} active={c.id === activeId} onOpen={open} />
            ))}
            {!side.channels.length && <p className="px-2.5 py-1 text-[12px] text-faint">No channels yet.</p>}
          </Section>
          <Section
            title="Direct messages"
            action={
              <button type="button" onClick={() => setModal("newDm")} className="grid h-6 w-6 place-items-center rounded text-faint hover:bg-panel-2 hover:text-ink" title="New message" aria-label="New message">
                <Icon name="plus" size={12} />
              </button>
            }
          >
            {side.dms.map((c) => (
              <SideItem key={c.id} c={c} active={c.id === activeId} onOpen={open} />
            ))}
            {!side.dms.length && (
              <button type="button" onClick={() => setModal("newDm")} className="px-2.5 py-1 text-left text-[12px] text-brand hover:underline">
                + Message someone
              </button>
            )}
          </Section>
        </div>
      </aside>

      {/* ── Conversation + side panel ── */}
      <div className={`min-h-0 md:flex ${mobileView === "list" ? "hidden" : "flex"}`}>
        <section className={`min-h-0 min-w-0 flex-1 flex-col ${mobileView === "chat" ? "flex" : "hidden md:flex"}`}>
          {!data ? (
            <div className="m-auto max-w-xs p-6 text-center text-sm text-muted">
              <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-panel-2 text-brand">
                <Icon name="chat" size={20} />
              </div>
              {loading ? "Opening…" : error || "Pick a channel or a person on the left."}
            </div>
          ) : (
            <>
              <header className="flex items-center gap-2 border-b border-line px-3 py-2.5 sm:px-4">
                <button type="button" onClick={() => setMobileView("list")} className="-ml-1 grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-panel-2 md:hidden" aria-label="Back to chats">
                  <Icon name="chevron" size={16} className="rotate-90" />
                </button>
                <button type="button" onClick={() => setModal("info")} className="min-w-0 flex-1 text-left">
                  <div className="flex items-center gap-1.5 truncate text-[15px] font-semibold">
                    {ch.kind === "channel" ? (ch.scope === "announce" ? <Icon name="speaker" size={14} className="text-faint" /> : ch.is_private ? <Icon name="lock" size={13} className="text-faint" /> : <span className="text-faint">#</span>) : null}
                    <span className="truncate">{ch.name}</span>
                    {ch.muted && <span className="rounded bg-panel-2 px-1.5 text-[10px] font-medium text-muted">Muted</span>}
                  </div>
                  <div className="truncate text-[11.5px] text-muted">{ch.topic || `${people.length} ${people.length === 1 ? "person" : "people"}`}</div>
                </button>
                <button type="button" onClick={() => setModal("info")} className="hidden items-center gap-1 rounded-md px-2 py-1 text-[12px] text-muted hover:bg-panel-2 sm:flex" title="People">
                  <Icon name="team" size={14} /> {people.length}
                </button>
                <button type="button" onClick={() => showPanel("pins")} className={`grid h-8 w-8 place-items-center rounded-md hover:bg-panel-2 ${panel === "pins" ? "text-amber-400" : "text-muted"}`} title="Pinned messages" aria-label="Pinned messages">
                  <Icon name="pin" size={15} />
                </button>
                <button type="button" onClick={() => showPanel("search")} className={`grid h-8 w-8 place-items-center rounded-md hover:bg-panel-2 ${panel === "search" ? "text-brand" : "text-muted"}`} title="Search" aria-label="Search">
                  <Icon name="search" size={15} />
                </button>
              </header>

              {error && <div className="border-b border-line bg-rose-500/10 px-4 py-1.5 text-[12px] text-rose-400">{error}</div>}

              <div
                ref={scroller}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
                }}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-3 sm:px-3"
              >
                {data.messages.length === 0 && (
                  <div className="mx-auto mt-10 max-w-sm px-4 text-center">
                    <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-panel-2 text-2xl">{ch.kind === "channel" ? "#" : "👋"}</div>
                    <div className="text-[15px] font-semibold">{ch.kind === "channel" ? `This is the start of #${ch.name}` : `This is the start of your chat with ${ch.name}`}</div>
                    <p className="mt-1 text-[13px] text-muted">{ch.topic || "Say hello, share files, drop a task in, or @mention someone."}</p>
                  </div>
                )}
                {data.messages.map((m, i) => {
                  const prev = data.messages[i - 1];
                  const newDay = !prev || dayKey(prev.created_at) !== dayKey(m.created_at);
                  return (
                    <div key={m.id}>
                      {newDay && (
                        <div className="relative my-3 flex items-center justify-center">
                          <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
                          <span className="relative rounded-full border border-line bg-panel px-3 py-0.5 text-[11px] font-medium text-muted">{dayLabel(m.created_at)}</span>
                        </div>
                      )}
                      {m.id === firstNew && (
                        <div className="relative my-2 flex items-center justify-end">
                          <span className="absolute inset-x-0 top-1/2 h-px bg-rose-500/60" />
                          <span className="relative mr-2 rounded bg-rose-500 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-white">New</span>
                        </div>
                      )}
                      <Message m={m} prev={newDay ? null : prev} meId={me.id} admin={me.admin} people={people} highlight={m.id === flash} act={act} />
                    </div>
                  );
                })}
              </div>

              {blocked === "join" ? (
                <div className="flex flex-col items-center gap-2 border-t border-line px-4 py-4 text-center">
                  <p className="text-[13px] text-muted">You&apos;re looking at #{ch.name}. Join to post and get its updates.</p>
                  <button type="button" onClick={async () => (await joinChannel(ch.id)).ok && (refreshChannel(), refreshSide())} className="btn-primary btn-sm">
                    Join channel
                  </button>
                </div>
              ) : (
                <Composer
                  key={ch.id}
                  channelId={ch.id}
                  people={people}
                  meId={me.id}
                  blocked={blocked}
                  editing={editing && !editing.parent_id ? editing : null}
                  onDoneEdit={() => (setEditing(null), refreshChannel())}
                  onSent={() => ((atBottom.current = true), refreshChannel(), refreshSide())}
                  placeholder={ch.kind === "channel" ? `Message #${ch.name}` : `Message ${ch.name}`}
                />
              )}
            </>
          )}
        </section>

        {/* ── Right panel ── */}
        {panel && (
          <aside className={`min-h-0 w-full flex-col border-line md:flex md:w-[380px] md:shrink-0 md:border-l ${mobileView === "panel" ? "flex" : "hidden"}`}>
            {panel === "thread" && (
              <>
                <PanelHead title="Thread" sub={ch ? (ch.kind === "channel" ? `#${ch.name}` : ch.name) : ""} onClose={closePanel} />
                <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
                  {!thread ? (
                    <p className="px-3 text-[13px] text-muted">Loading…</p>
                  ) : (
                    <>
                      <Message m={thread.parent} meId={me.id} admin={me.admin} people={people} inThread act={act} />
                      <div className="relative my-3 flex items-center px-2">
                        <span className="text-[11.5px] text-muted">
                          {thread.replies.length} {thread.replies.length === 1 ? "reply" : "replies"}
                        </span>
                        <span className="ml-2 h-px flex-1 bg-line" />
                      </div>
                      {thread.replies.map((m, i) => (
                        <Message key={m.id} m={m} prev={thread.replies[i - 1]} meId={me.id} admin={me.admin} people={people} inThread act={act} />
                      ))}
                    </>
                  )}
                </div>
                {thread && (
                  <Composer
                    key={`t-${threadId}`}
                    channelId={thread.parent.channel_id}
                    parentId={thread.parent.id}
                    people={people}
                    meId={me.id}
                    canShareTasks={false}
                    blocked={thread.canPost ? "" : "Join the channel to reply."}
                    editing={editing && editing.parent_id === thread.parent.id ? editing : null}
                    onDoneEdit={() => (setEditing(null), refreshThread())}
                    onSent={() => (refreshThread(), refreshChannel())}
                    placeholder="Reply…"
                  />
                )}
              </>
            )}
            {panel === "pins" && (
              <>
                <PanelHead title="Pinned messages" sub={ch ? (ch.kind === "channel" ? `#${ch.name}` : ch.name) : ""} onClose={closePanel} />
                <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
                  {pins === null && <p className="px-3 text-[13px] text-muted">Loading…</p>}
                  {pins?.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-muted">Nothing pinned yet. Hover a message and press the pin to keep it here.</p>}
                  {(pins || []).map((m) => (
                    <button key={m.id} type="button" onClick={() => jumpTo({ id: m.id, channel_id: m.channel_id, parent_id: m.parent_id })} className="mb-2 block w-full rounded-xl border border-line p-3 text-left hover:border-brand/40">
                      <div className="flex items-center gap-2 text-[12px]">
                        <Avatar name={m.author} size={18} /> <span className="font-medium">{m.author}</span> <span className="text-faint">{shortTime(m.created_at)}</span>
                      </div>
                      <p className="mt-1 line-clamp-4 whitespace-pre-wrap break-words text-[13px] text-ink/85">{m.body || (m.task ? `📋 ${m.task.title}` : "📎 File")}</p>
                    </button>
                  ))}
                </div>
              </>
            )}
            {panel === "search" && (
              <>
                <PanelHead title="Search" sub="Every channel and chat you're in" onClose={closePanel} />
                <div className="border-b border-line px-3 py-2.5">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setHits("loading");
                      const r = await searchChat(q);
                      setHits(r.hits || []);
                    }}
                    className="flex gap-2"
                  >
                    <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Words to find" className="field h-9 flex-1" />
                    <button type="submit" className="btn-primary btn-sm">
                      Search
                    </button>
                  </form>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
                  {hits === "loading" && <p className="px-3 text-[13px] text-muted">Searching…</p>}
                  {Array.isArray(hits) && !hits.length && <p className="px-3 py-6 text-center text-[13px] text-muted">Nothing found.</p>}
                  {Array.isArray(hits) &&
                    hits.map((h) => (
                      <button key={h.id} type="button" onClick={() => jumpTo(h)} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-panel-2">
                        <div className="flex items-center gap-2 text-[11.5px] text-muted">
                          <span className="font-medium text-ink">{h.author}</span> in {h.where} · {shortTime(h.created_at)}
                          {h.parent_id && <span className="rounded bg-panel-2 px-1">thread</span>}
                        </div>
                        <p className="line-clamp-2 text-[13px]">{h.body}</p>
                      </button>
                    ))}
                </div>
              </>
            )}
            {panel === "reminders" && (
              <>
                <PanelHead title="Reminders" sub="Messages you asked to be reminded about" onClose={closePanel} />
                <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
                  {rems === null && <p className="px-3 text-[13px] text-muted">Loading…</p>}
                  {rems?.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-muted">No reminders. Hover a message and press the clock to set one.</p>}
                  {(rems || []).map((r) => (
                    <div key={r.id} className={`mb-2 rounded-xl border p-3 ${r.due ? "border-sky-500/50 bg-sky-500/5" : "border-line"}`}>
                      <div className="flex items-center gap-2 text-[11.5px]">
                        <Icon name="clock" size={12} className={r.due ? "text-sky-400" : "text-faint"} />
                        <span className={r.due ? "font-semibold text-sky-400" : "text-muted"}>{r.due ? "Due now" : shortTime(r.remind_at)}</span>
                        <span className="text-faint">· {r.author} in {r.where}</span>
                      </div>
                      <p className="mt-1 line-clamp-3 text-[13px]">{r.body}</p>
                      <div className="mt-2 flex gap-2">
                        <button type="button" onClick={() => jumpTo({ id: r.message_id, channel_id: r.channel_id, parent_id: r.parent_id })} className="btn-ghost btn-sm">
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await doneReminder(r.id);
                            setRems((list) => list.filter((x) => x.id !== r.id));
                            refreshSide();
                            router.refresh();
                          }}
                          className="btn-ghost btn-sm"
                        >
                          <Icon name="check" size={12} /> Done
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </aside>
        )}
      </div>

      {modal === "newChannel" && <NewChannel onClose={() => setModal("")} onDone={(id) => (setModal(""), refreshSide(), open(id))} />}
      {modal === "newDm" && <NewMessage onClose={() => setModal("")} onDone={(id) => (setModal(""), refreshSide(), open(id))} />}
      {modal === "browse" && <Browse onClose={() => setModal("")} onDone={(id, joined) => (setModal(""), joined && refreshSide(), open(id))} />}
      {modal === "info" && data && (
        <ChannelInfo
          data={data}
          onClose={() => setModal("")}
          onChanged={() => (refreshChannel(), refreshSide())}
          onLeft={() => (setModal(""), setData(null), setActiveId(""), setMobileView("list"), refreshSide())}
          onAdd={() => setModal("add")}
        />
      )}
      {modal === "add" && data && <AddPeople channel={data.channel} inIt={people} onClose={() => setModal("info")} onDone={() => (setModal(""), refreshChannel())} />}
      <ImageViewer file={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}
