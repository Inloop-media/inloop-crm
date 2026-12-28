import "server-only";
import { MAX_FILE, MAX_FILE_MB } from "@/lib/fileLimit";
import { cache } from "react";
import { after } from "next/server";
import { tagsEveryone } from "@/lib/mentionAll";
import { db } from "@/lib/supabase/server";
import { pushTo } from "@/lib/push";
import { dmContacts } from "@/lib/dm";
import { runnersOf, teamLeadIdsOf } from "@/lib/groups";
import { canAnnounce, canAssignTasks, canMakeGroups } from "@/lib/permissions";
import { mediaLinks } from "@/lib/media";
import { safeFileName } from "@/lib/fileName";

// Chat — LOOP's own Slack-style messaging (migration 043).
//   Channels: team / brand / project / department / announcements. Public ones anyone can join;
//   private ones only by invite. "Everyone" channels and department channels (tied to a group) keep their
//   people in sync on their own. Announcement channels: only admins and CBOs post.
//   Direct messages (1:1) and small group DMs, with the people you may already message in LOOP.
//   Threads, reactions, edit, delete, pins, @mentions, task cards, files, "remind me", search, unread.
// Live: a Realtime broadcast on `chat-{memberId}` that only says "channel X changed"; the page reloads it
// through these permission-checked functions (same pattern as direct messages).

const BUCKET = "lead-docs";
const MAX_TEXT = 8000;
export const CHAT_MAX_FILE = MAX_FILE;
export const REACTIONS = ["👍", "❤️", "😂", "🎉", "👀", "✅", "🙏", "🔥"];
const isAdmin = (me) => me.role === "admin";
const clean = (v, max) => String(v ?? "").trim().slice(0, max);
const isUuid = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ""));
const NOT_SET_UP = "Chat isn't set up yet — run migration 043 in Supabase.";
const missing = (error) => error && /chat_|does not exist|schema cache/i.test(error.message || "");

/** Tell these members' open pages that a channel changed. Never throws. */
async function ping(memberIds, payload) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const ids = [...new Set((memberIds || []).filter(Boolean))];
  if (!url || !key || !ids.length) return;
  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messages: ids.map((id) => ({ topic: `chat-${id}`, event: "msg", payload })) }),
    });
  } catch {}
}

// ── Who's in what ─────────────────────────────────────────────────────────────────────────────

/** Everyone in a group, its heads, its CBO and its team leads. */
async function groupPeople(groupId) {
  const { data: g } = await db().from("groups").select("*, group_members(member_id)").eq("id", groupId).maybeSingle();
  if (!g) return [];
  return [...new Set([...(g.group_members || []).map((x) => x.member_id), ...runnersOf(g), ...teamLeadIdsOf(g)])];
}

/**
 * Puts me in the channels I belong to on my own: "everyone" channels, and department channels of groups
 * I'm in (or run). `auto` is every such channel, `rows` the ones I'm in. True when some were added.
 */
async function joinAutoChannels(me, auto, rows) {
  const joined = new Set(rows.map((r) => r.channel.id));
  const myGroups = new Set([...(me.groups || []), ...(me.ledGroups || []), ...(me.leadGroups || [])].map((g) => g.id));
  const want = auto.filter((c) => !joined.has(c.id) && (c.everyone || myGroups.has(c.group_id))).map((c) => ({ channel_id: c.id, member_id: me.id }));
  if (!want.length) return false;
  await db().from("chat_members").upsert(want, { onConflict: "channel_id,member_id", ignoreDuplicates: true });
  return true;
}

async function membership(channelId, memberId) {
  const { data } = await db().from("chat_members").select("role, last_read_at, muted").eq("channel_id", channelId).eq("member_id", memberId).maybeSingle();
  return data || null;
}

async function channelRow(id) {
  if (!isUuid(id)) return null;
  const { data } = await db().from("chat_channels").select("*").eq("id", id).maybeSingle();
  return data || null;
}

/** Can I read this channel? Members can; public channels anyone can peek into; admin sees all. */
async function access(me, channelId) {
  if (!isUuid(channelId)) return { error: "That conversation doesn't exist." };
  const [ch, mine] = await Promise.all([channelRow(channelId), membership(channelId, me.id)]);
  if (!ch) return { error: "That conversation doesn't exist." };
  const canRead = Boolean(mine) || isAdmin(me) || (ch.kind === "channel" && !ch.is_private);
  if (!canRead) return { error: "You're not in this conversation." };
  return { ch, mine };
}

const canPostIn = (me, ch, mine) => !ch.archived_at && Boolean(mine) && (ch.posting !== "admins" || canAnnounce(me));
const canManage = (me, ch, mine) => isAdmin(me) || ch.created_by === me.id || mine?.role === "owner";

async function memberIdsOf(channelId) {
  const { data } = await db().from("chat_members").select("member_id, muted").eq("channel_id", channelId);
  return data || [];
}

/** { memberId: name } for everyone, read once per page. Can be asked for alongside the messages. */
const names = cache(async () => {
  const { data } = await db().from("members").select("id, name");
  return Object.fromEntries((data || []).map((m) => [m.id, m.name]));
});

// ── The sidebar ───────────────────────────────────────────────────────────────────────────────

/**
 * My channels and DMs with unread counts:
 *   { ok, channels: [...], dms: [...], mentions, reminders }   or   { ok: false, error } before migration 043.
 * Read once per page (the menu's Chat number and the chat itself both ask).
 */
export const sidebar = cache(async (me) => {
  const myRows = () => db().from("chat_members").select("role, last_read_at, muted, channel:chat_channels!inner(*)").eq("member_id", me.id);
  let [{ data: rows, error }, { data: auto }, { data: rem }] = await Promise.all([
    myRows(),
    db().from("chat_channels").select("id, everyone, group_id").is("archived_at", null).or("everyone.eq.true,group_id.not.is.null"),
    db().from("chat_reminders").select("id, remind_at").eq("member_id", me.id).is("done_at", null),
  ]);
  if (!error && (await joinAutoChannels(me, auto || [], rows || []))) ({ data: rows, error } = await myRows());
  if (error) return { ok: false, error: missing(error) ? NOT_SET_UP : error.message };
  const live = (rows || []).filter((r) => !r.channel.archived_at);
  const ids = live.map((r) => r.channel.id);
  const oldest = live.reduce((min, r) => (r.last_read_at < min ? r.last_read_at : min), new Date().toISOString());
  const unread = {};
  const mentionIn = {};
  const dmIds = live.filter((r) => r.channel.kind !== "channel").map((r) => r.channel.id);
  const [{ data: fresh }, { data: mem }] = await Promise.all([
    ids.length
      ? db()
          .from("chat_messages")
          .select("channel_id, author_id, created_at, mentions, parent_id")
          .in("channel_id", ids)
          .gt("created_at", oldest)
          .is("deleted_at", null)
          .neq("author_id", me.id)
          .limit(3000)
      : { data: [] },
    dmIds.length ? db().from("chat_members").select("channel_id, member:members(id, name)").in("channel_id", dmIds) : { data: [] },
  ]);
  if (ids.length) {
    const readAt = Object.fromEntries(live.map((r) => [r.channel.id, r.last_read_at]));
    for (const m of fresh || []) {
      if (m.created_at <= readAt[m.channel_id]) continue;
      if (!m.parent_id) unread[m.channel_id] = (unread[m.channel_id] || 0) + 1;
      if ((m.mentions || []).includes(me.id)) mentionIn[m.channel_id] = (mentionIn[m.channel_id] || 0) + 1;
    }
  }
  // Names for DMs: the other people in them
  const people = {};
  for (const x of mem || []) if (x.member && x.member.id !== me.id) (people[x.channel_id] ||= []).push({ id: x.member.id, name: x.member.name });
  const shape = (r) => ({
    id: r.channel.id,
    kind: r.channel.kind,
    name: r.channel.kind === "channel" ? r.channel.name : (people[r.channel.id] || []).map((p) => p.name).join(", ") || "Just you",
    people: people[r.channel.id] || [],
    topic: r.channel.topic,
    scope: r.channel.scope,
    is_private: r.channel.is_private,
    posting: r.channel.posting,
    muted: r.muted,
    last: r.channel.last_message_at,
    unread: unread[r.channel.id] || 0,
    mentions: mentionIn[r.channel.id] || 0,
  });
  const channels = live.filter((r) => r.channel.kind === "channel").map(shape).sort((a, b) => (a.scope === "announce" ? -1 : b.scope === "announce" ? 1 : a.name.localeCompare(b.name)));
  const dms = live.filter((r) => r.channel.kind !== "channel").map(shape).sort((a, b) => b.last.localeCompare(a.last));
  const now = new Date().toISOString();
  return {
    ok: true,
    channels,
    dms,
    canCreate: canMakeGroups(me),
    reminders: { due: (rem || []).filter((r) => r.remind_at <= now).length, all: (rem || []).length },
  };
});

/** Unread count for the nav badge (top-level messages in my channels, plus due reminders). */
export async function chatUnread(me) {
  const s = await sidebar(me).catch(() => null);
  if (!s?.ok) return 0;
  return [...s.channels, ...s.dms].filter((c) => !c.muted || c.mentions).reduce((n, c) => n + c.unread, 0) + s.reminders.due;
}

/** Public channels I'm not in, to browse and join. */
export async function browse(me) {
  const { data: mine } = await db().from("chat_members").select("channel_id").eq("member_id", me.id);
  const inIt = new Set((mine || []).map((m) => m.channel_id));
  let q = db().from("chat_channels").select("id, name, topic, scope, is_private, created_at").eq("kind", "channel").is("archived_at", null).order("name");
  if (!isAdmin(me)) q = q.eq("is_private", false);
  const { data, error } = await q;
  if (error) return [];
  const list = (data || []).filter((c) => !inIt.has(c.id));
  const counts = {};
  if (list.length) {
    const { data: m } = await db().from("chat_members").select("channel_id").in("channel_id", list.map((c) => c.id));
    for (const x of m || []) counts[x.channel_id] = (counts[x.channel_id] || 0) + 1;
  }
  return list.map((c) => ({ ...c, people: counts[c.id] || 0 }));
}

/** People I can start a DM with (same rule as direct messages). */
/** Everyone active at Inloop can be messaged. Your manager, team and leads come first, then everyone else A–Z. */
async function chatContacts(me) {
  const [close, { data: people }, gm] = await Promise.all([
    dmContacts(me),
    db().from("members").select("id, name, role").eq("active", true).order("name"),
    db().from("group_members").select("member_id, group:groups(name)"),
  ]);
  const groupsOf = {};
  for (const r of gm.error ? [] : gm.data || []) if (r.group?.name) (groupsOf[r.member_id] ||= []).push(r.group.name);
  const out = close.map((c) => ({ id: c.id, name: c.name, label: c.label }));
  const seen = new Set([me.id, ...out.map((c) => c.id)]);
  for (const p of people || []) {
    if (seen.has(p.id)) continue;
    const label = p.role === "admin" ? "Admin" : p.role === "ops" ? "Ops" : (groupsOf[p.id] || []).join(", ") || "Team";
    out.push({ id: p.id, name: p.name, label });
  }
  return out;
}

export async function dmPeople(me) {
  return chatContacts(me);
}

// ── Reading ───────────────────────────────────────────────────────────────────────────────────

async function sign(messages) {
  const paths = messages.flatMap((m) => (m.attachments || []).map((a) => a.path)).filter(Boolean);
  let signed = {};
  if (paths.length) {
    signed = mediaLinks(paths);
  }
  for (const m of messages) m.attachments = (m.attachments || []).map((a) => ({ ...a, href: signed[a.path] || "" }));
}

/** Adds author names, reactions, task cards, pins and reply avatars to messages. */
async function decorate(me, messages, channelId) {
  if (!messages.length) return messages;
  const ids = messages.map((m) => m.id);
  const taskIds = messages.map((m) => m.task_id).filter(Boolean);
  const [{ data: reacts }, { data: pins }, tasksRes, { data: rem }, { data: replies }, who] = await Promise.all([
    db().from("chat_reactions").select("message_id, member_id, emoji").in("message_id", ids),
    db().from("chat_pins").select("message_id").eq("channel_id", channelId),
    taskIds.length ? db().from("tasks").select("id, title, status, kind, due_at, assignee_id, brand:brands(name)").in("id", taskIds) : { data: [] },
    db().from("chat_reminders").select("message_id, remind_at").eq("member_id", me.id).is("done_at", null).in("message_id", ids),
    db().from("chat_messages").select("parent_id, author_id").in("parent_id", ids).is("deleted_at", null).limit(2000),
    names(),
  ]);
  const pinned = new Set((pins || []).map((p) => p.message_id));
  const tasks = Object.fromEntries((tasksRes.data || []).map((t) => [t.id, { id: t.id, title: t.title, status: t.status, kind: t.kind, due_at: t.due_at, brand: t.brand?.name || "", assignee: who[t.assignee_id] || "" }]));
  const reminders = Object.fromEntries((rem || []).map((r) => [r.message_id, r.remind_at]));
  const repliers = {};
  for (const r of replies || []) {
    const list = (repliers[r.parent_id] ||= []);
    if (!list.includes(r.author_id)) list.push(r.author_id);
  }
  await sign(messages);
  return messages.map((m) => {
    const grouped = {};
    for (const r of (reacts || []).filter((x) => x.message_id === m.id)) (grouped[r.emoji] ||= []).push(r.member_id);
    const deleted = Boolean(m.deleted_at);
    return {
      ...m,
      body: deleted ? "" : m.body,
      attachments: deleted ? [] : m.attachments,
      author: who[m.author_id] || "Someone",
      reactions: Object.entries(grouped).map(([emoji, by]) => ({ emoji, count: by.length, mine: by.includes(me.id), names: by.map((id) => who[id] || "Someone") })),
      task: m.task_id ? tasks[m.task_id] || null : null,
      pinned: pinned.has(m.id),
      remind_at: reminders[m.id] || null,
      repliers: (repliers[m.id] || []).slice(0, 4).map((id) => who[id] || "Someone"),
    };
  });
}

const MSG_FIELDS = "id, channel_id, author_id, parent_id, body, attachments, mentions, task_id, kind, reply_count, last_reply_at, edited_at, deleted_at, created_at";

/** A channel: its header, people, my rights and its latest messages (oldest first). */
export async function openChannel(me, channelId, limit = 150) {
  const { ch, mine, error } = await access(me, channelId);
  if (error) return { ok: false, error };
  const [{ data: msgs }, members, who] = await Promise.all([
    db().from("chat_messages").select(MSG_FIELDS).eq("channel_id", ch.id).is("parent_id", null).order("created_at", { ascending: false }).limit(limit),
    memberIdsOf(ch.id),
    names(),
  ]);
  const messages = await decorate(me, (msgs || []).reverse(), ch.id);
  const people = members.map((m) => ({ id: m.member_id, name: who[m.member_id] || "Someone" })).sort((a, b) => a.name.localeCompare(b.name));
  return {
    ok: true,
    channel: {
      id: ch.id,
      kind: ch.kind,
      name: ch.kind === "channel" ? ch.name : people.filter((p) => p.id !== me.id).map((p) => p.name).join(", ") || "Just you",
      topic: ch.topic,
      scope: ch.scope,
      is_private: ch.is_private,
      posting: ch.posting,
      everyone: ch.everyone,
      auto: ch.everyone || Boolean(ch.group_id),
      archived: Boolean(ch.archived_at),
      last_read_at: mine?.last_read_at || null,
      muted: Boolean(mine?.muted),
    },
    people,
    joined: Boolean(mine),
    canPost: canPostIn(me, ch, mine),
    canManage: ch.kind === "channel" && canManage(me, ch, mine),
    canShareTasks: true,
    messages,
  };
}

/** A thread: the first message and its replies. */
export async function openThread(me, parentId) {
  if (!isUuid(parentId)) return { ok: false, error: "Invalid request." };
  const { data: parent } = await db().from("chat_messages").select(MSG_FIELDS).eq("id", parentId).maybeSingle();
  if (!parent) return { ok: false, error: "That message is gone." };
  const { ch, mine, error } = await access(me, parent.channel_id);
  if (error) return { ok: false, error };
  const { data: replies } = await db().from("chat_messages").select(MSG_FIELDS).eq("parent_id", parent.id).order("created_at").limit(500);
  const all = await decorate(me, [parent, ...(replies || [])], ch.id);
  return { ok: true, parent: all[0], replies: all.slice(1), canPost: canPostIn(me, { ...ch, posting: "all" }, mine) };
}

export async function markRead(me, channelId) {
  if (!isUuid(channelId)) return;
  const { error } = await db().from("chat_members").update({ last_read_at: new Date().toISOString() }).eq("channel_id", channelId).eq("member_id", me.id);
  if (error) console.error("chat: couldn't mark read", error.message);
}

// ── Writing ───────────────────────────────────────────────────────────────────────────────────

export async function uploadUrl(me, channelId, fileName, size) {
  const { ch, mine, error } = await access(me, channelId);
  if (error) return { ok: false, error };
  if (!mine) return { ok: false, error: "Join the channel first." };
  if (!(size > 0) || size > CHAT_MAX_FILE) return { ok: false, error: `Files must be under ${MAX_FILE_MB} MB.` };
  const safe = safeFileName(fileName);
  const path = `chat/${ch.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safe}`;
  const { data, error: e } = await db().storage.from(BUCKET).createSignedUploadUrl(path);
  if (e) return { ok: false, error: e.message };
  return { ok: true, path: data.path, token: data.token };
}

/** Saves a message (or a thread reply / a task card), and tells the right people. */
export async function send(me, channelId, { body, attachments, parentId, taskId, mentions }) {
  const { ch, mine, error } = await access(me, channelId);
  if (error) return { ok: false, error };
  let parent = null;
  if (parentId) {
    if (!isUuid(parentId)) return { ok: false, error: "Invalid request." };
    const { data } = await db().from("chat_messages").select("id, channel_id, author_id, parent_id").eq("id", parentId).maybeSingle();
    if (!data || data.channel_id !== ch.id || data.parent_id) return { ok: false, error: "That thread is gone." };
    parent = data;
  }
  // Anyone in the channel may reply in a thread, even in announcements; new posts follow the channel's rule
  if (!mine) return { ok: false, error: ch.kind === "channel" && !ch.is_private ? "Join the channel to post." : "You're not in this conversation." };
  if (!parent && !canPostIn(me, ch, mine)) return { ok: false, error: ch.archived_at ? "This channel is archived." : "Only admins and co-founders post here. Reply in a thread instead." };
  const text = clean(body, MAX_TEXT);
  const prefix = `chat/${ch.id}/`;
  const files = (Array.isArray(attachments) ? attachments : [])
    .filter((a) => typeof a?.path === "string" && a.path.startsWith(prefix) && !a.path.includes(".."))
    .slice(0, 10)
    .map((a) => ({ path: a.path, name: clean(a.name || "file", 200), size: Number(a.size) || 0, type: clean(a.type, 100) }));
  let task = null;
  if (taskId) {
    if (!isUuid(taskId)) return { ok: false, error: "Invalid task." };
    const { data } = await db().from("tasks").select("id, title, assignee_id, assigned_by").eq("id", taskId).maybeSingle();
    if (!data || !(canAssignTasks(me) || data.assignee_id === me.id || data.assigned_by === me.id)) return { ok: false, error: "You can't share that task." };
    task = data;
  }
  if (!text && !files.length && !task) return { ok: false, error: "Write a message first." };
  const people = await memberIdsOf(ch.id);
  const inChannel = new Set(people.map((p) => p.member_id));
  // @all tags everyone here
  const asked = tagsEveryone(text) ? [...inChannel] : Array.isArray(mentions) ? mentions : [];
  const tagged = [...new Set(asked.filter((id) => isUuid(id) && inChannel.has(id) && id !== me.id))];

  const { data: row, error: e } = await db()
    .from("chat_messages")
    .insert({ channel_id: ch.id, author_id: me.id, parent_id: parent?.id || null, body: text, attachments: files, mentions: tagged, task_id: task?.id || null, kind: task ? "task" : "text" })
    .select("id, created_at")
    .single();
  if (e) return { ok: false, error: missing(e) ? NOT_SET_UP : e.message };
  const at = row.created_at;
  if (parent) {
    const { count } = await db().from("chat_messages").select("id", { count: "exact", head: true }).eq("parent_id", parent.id).is("deleted_at", null);
    await db().from("chat_messages").update({ reply_count: count || 0, last_reply_at: at }).eq("id", parent.id);
  }
  await Promise.all([
    db().from("chat_channels").update({ last_message_at: at }).eq("id", ch.id),
    db().from("chat_members").update({ last_read_at: at }).eq("channel_id", ch.id).eq("member_id", me.id),
  ]);
  await ping([...inChannel], { c: ch.id, t: parent?.id || null });

  // Who gets a phone notification: DMs → the others; @mentions; a thread → its starter and the people in it;
  // announcements → everyone. Muted channels only notify on @mentions (and @all).
  const muted = new Set(people.filter((p) => p.muted).map((p) => p.member_id));
  let notify = [...tagged];
  if (ch.kind !== "channel") notify.push(...people.map((p) => p.member_id).filter((id) => !muted.has(id)));
  else if (ch.scope === "announce" && !parent) notify.push(...people.map((p) => p.member_id).filter((id) => !muted.has(id)));
  if (parent) {
    const { data: inThread } = await db().from("chat_messages").select("author_id").eq("parent_id", parent.id).limit(200);
    notify.push(...[parent.author_id, ...(inThread || []).map((r) => r.author_id)].filter((id) => !muted.has(id)));
  }
  notify = [...new Set(notify)].filter((id) => id && id !== me.id && inChannel.has(id));
  if (notify.length) {
    const where = ch.kind === "channel" ? `#${ch.name}` : "";
    const preview = (task ? `📋 ${task.title}` : text || (files.length === 1 ? `📎 ${files[0].name}` : `📎 ${files.length} files`)).slice(0, 140);
    after(() =>
      pushTo(notify, {
        title: `${me.name}${where ? ` in ${where}` : ""}${parent ? " (thread)" : ""}`,
        body: preview,
        url: `/chat?c=${ch.id}${parent ? `&t=${parent.id}` : `&m=${row.id}`}`,
        tag: `chat-${ch.id}`,
      })
    );
  }
  return { ok: true, id: row.id };
}

async function ownMessage(me, messageId, { anyAdmin = false } = {}) {
  if (!isUuid(messageId)) return { error: "Invalid request." };
  const { data: m } = await db().from("chat_messages").select("id, channel_id, author_id, parent_id, deleted_at, attachments, task_id").eq("id", messageId).maybeSingle();
  if (!m || m.deleted_at) return { error: "That message is gone." };
  if (m.author_id !== me.id && !(anyAdmin && isAdmin(me))) return { error: "You can only change messages you sent." };
  return { m };
}

export async function editMessage(me, messageId, body) {
  const { m, error } = await ownMessage(me, messageId);
  if (error) return { ok: false, error };
  const text = clean(body, MAX_TEXT);
  if (!text && !(m.attachments || []).length && !m.task_id) return { ok: false, error: "Write something — or delete the message." };
  const { error: e } = await db().from("chat_messages").update({ body: text, edited_at: new Date().toISOString() }).eq("id", m.id);
  if (e) return { ok: false, error: e.message };
  await ping((await memberIdsOf(m.channel_id)).map((p) => p.member_id), { c: m.channel_id, t: m.parent_id });
  return { ok: true };
}

/** Deletes a message (yours; admins can remove anyone's). It shows "This message was deleted". */
export async function deleteMessage(me, messageId) {
  const { m, error } = await ownMessage(me, messageId, { anyAdmin: true });
  if (error) return { ok: false, error };
  const paths = (m.attachments || []).map((a) => a.path).filter(Boolean);
  const { error: e } = await db().from("chat_messages").update({ deleted_at: new Date().toISOString(), body: "", attachments: [], mentions: [], task_id: null }).eq("id", m.id);
  if (e) return { ok: false, error: e.message };
  if (paths.length) await db().storage.from(BUCKET).remove(paths);
  await db().from("chat_pins").delete().eq("message_id", m.id);
  if (m.parent_id) {
    const { count } = await db().from("chat_messages").select("id", { count: "exact", head: true }).eq("parent_id", m.parent_id).is("deleted_at", null);
    await db().from("chat_messages").update({ reply_count: count || 0 }).eq("id", m.parent_id);
  }
  await ping((await memberIdsOf(m.channel_id)).map((p) => p.member_id), { c: m.channel_id, t: m.parent_id });
  return { ok: true };
}

async function messageInMyChannel(me, messageId) {
  if (!isUuid(messageId)) return { error: "Invalid request." };
  const { data: m } = await db().from("chat_messages").select("id, channel_id, parent_id, deleted_at").eq("id", messageId).maybeSingle();
  if (!m || m.deleted_at) return { error: "That message is gone." };
  const { ch, mine, error } = await access(me, m.channel_id);
  if (error) return { error };
  if (!mine) return { error: "Join the channel first." };
  return { m, ch, mine };
}

export async function toggleReaction(me, messageId, emoji) {
  if (!REACTIONS.includes(emoji)) return { ok: false, error: "Pick one of the reactions." };
  const { m, error } = await messageInMyChannel(me, messageId);
  if (error) return { ok: false, error };
  const key = { message_id: m.id, member_id: me.id, emoji };
  const { data: had } = await db().from("chat_reactions").select("emoji").match(key).maybeSingle();
  if (had) await db().from("chat_reactions").delete().match(key);
  else await db().from("chat_reactions").insert(key);
  await ping((await memberIdsOf(m.channel_id)).map((p) => p.member_id), { c: m.channel_id, t: m.parent_id });
  return { ok: true };
}

export async function togglePin(me, messageId) {
  const { m, error } = await messageInMyChannel(me, messageId);
  if (error) return { ok: false, error };
  const key = { channel_id: m.channel_id, message_id: m.id };
  const { data: had } = await db().from("chat_pins").select("message_id").match(key).maybeSingle();
  if (had) await db().from("chat_pins").delete().match(key);
  else await db().from("chat_pins").insert({ ...key, pinned_by: me.id });
  await ping((await memberIdsOf(m.channel_id)).map((p) => p.member_id), { c: m.channel_id });
  return { ok: true, pinned: !had };
}

export async function pinnedMessages(me, channelId) {
  const { ch, error } = await access(me, channelId);
  if (error) return { ok: false, error };
  const { data: pins } = await db().from("chat_pins").select("message_id, pinned_at").eq("channel_id", ch.id).order("pinned_at", { ascending: false });
  const ids = (pins || []).map((p) => p.message_id);
  if (!ids.length) return { ok: true, messages: [] };
  const { data: msgs } = await db().from("chat_messages").select(MSG_FIELDS).in("id", ids).is("deleted_at", null);
  const order = Object.fromEntries(ids.map((id, i) => [id, i]));
  return { ok: true, messages: (await decorate(me, msgs || [], ch.id)).sort((a, b) => order[a.id] - order[b.id]) };
}

/** "Remind me about this" — shows in Reminders (and the Chat badge) when it's due. */
export async function remindMe(me, messageId, when) {
  const { m, error } = await messageInMyChannel(me, messageId);
  if (error) return { ok: false, error };
  const at = new Date(when);
  if (Number.isNaN(at.getTime()) || at < new Date(Date.now() - 60000)) return { ok: false, error: "Pick a time in the future." };
  await db().from("chat_reminders").delete().eq("member_id", me.id).eq("message_id", m.id).is("done_at", null);
  const { error: e } = await db().from("chat_reminders").insert({ member_id: me.id, message_id: m.id, remind_at: at.toISOString() });
  if (e) return { ok: false, error: e.message };
  return { ok: true };
}

export async function reminders(me) {
  const { data, error } = await db()
    .from("chat_reminders")
    .select("id, remind_at, message:chat_messages(id, channel_id, parent_id, body, author_id, deleted_at, task_id, attachments, channel:chat_channels(name, kind))")
    .eq("member_id", me.id)
    .is("done_at", null)
    .order("remind_at");
  if (error) return [];
  const who = await names();
  return (data || [])
    .filter((r) => r.message && !r.message.deleted_at)
    .map((r) => ({
      id: r.id,
      remind_at: r.remind_at,
      due: r.remind_at <= new Date().toISOString(),
      message_id: r.message.id,
      channel_id: r.message.channel_id,
      parent_id: r.message.parent_id,
      where: r.message.channel?.kind === "channel" ? `#${r.message.channel.name}` : "Direct message",
      author: who[r.message.author_id] || "Someone",
      body: r.message.body || (r.message.task_id ? "📋 Task" : (r.message.attachments || []).length ? "📎 File" : ""),
    }));
}

export async function finishReminder(me, id) {
  if (!isUuid(id)) return { ok: false, error: "Invalid request." };
  await db().from("chat_reminders").update({ done_at: new Date().toISOString() }).eq("id", id).eq("member_id", me.id);
  return { ok: true };
}

/** Search every conversation I'm in (newest first). */
export async function search(me, q) {
  const term = clean(q, 100);
  if (term.length < 2) return [];
  const { data: mine } = await db().from("chat_members").select("channel_id").eq("member_id", me.id);
  const ids = (mine || []).map((m) => m.channel_id);
  if (!ids.length) return [];
  const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const { data, error } = await db()
    .from("chat_messages")
    .select("id, channel_id, parent_id, author_id, body, created_at, channel:chat_channels(name, kind)")
    .in("channel_id", ids)
    .is("deleted_at", null)
    .ilike("body", like)
    .order("created_at", { ascending: false })
    .limit(60);
  if (error) return [];
  const who = await names();
  return (data || []).map((m) => ({ id: m.id, channel_id: m.channel_id, parent_id: m.parent_id, body: m.body, created_at: m.created_at, author: who[m.author_id] || "Someone", where: m.channel?.kind === "channel" ? `#${m.channel.name}` : "Direct message" }));
}

/** Tasks I can drop into a chat as a card. */
export async function taskChoices(me, q = "") {
  let query = db().from("tasks").select("id, title, status, brand:brands(name)").order("updated_at", { ascending: false }).limit(30);
  if (!canAssignTasks(me)) query = query.or(`assignee_id.eq.${me.id},assigned_by.eq.${me.id}`);
  const term = clean(q, 80);
  if (term) query = query.ilike("title", `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  const { data } = await query;
  return (data || []).map((t) => ({ id: t.id, title: t.title, status: t.status, brand: t.brand?.name || "" }));
}

// ── Channels and DMs ──────────────────────────────────────────────────────────────────────────

const slug = (s) =>
  clean(s, 60)
    .toLowerCase()
    .replace(/^#/, "")
    .replace(/[^a-z0-9ऀ-ॿ]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Admin and the CBOs make channels: team, brand, project or department (a group), public or private. */
export async function createChannel(me, input) {
  if (!canMakeGroups(me)) return { ok: false, error: "Only admins and co-founders can make channels." };
  const name = slug(input?.name);
  if (name.length < 2) return { ok: false, error: "Give the channel a name." };
  const scope = ["team", "brand", "project", "department", "announce"].includes(input?.scope) ? input.scope : "team";
  const brandId = scope === "brand" && isUuid(input?.brandId) ? input.brandId : null;
  const groupId = scope === "department" && isUuid(input?.groupId) ? input.groupId : null;
  if (scope === "brand" && !brandId) return { ok: false, error: "Pick the brand." };
  if (scope === "department" && !groupId) return { ok: false, error: "Pick the department." };
  const { data: same } = await db().from("chat_channels").select("id").eq("kind", "channel").eq("name", name).is("archived_at", null).maybeSingle();
  if (same) return { ok: false, error: `#${name} already exists.` };
  const row = {
    kind: "channel",
    name,
    topic: clean(input?.topic, 200),
    scope,
    brand_id: brandId,
    group_id: groupId,
    is_private: Boolean(input?.isPrivate) && scope !== "announce",
    everyone: scope === "announce" || Boolean(input?.everyone),
    posting: scope === "announce" ? "admins" : "all",
    created_by: me.id,
  };
  const { data: ch, error } = await db().from("chat_channels").insert(row).select("id").single();
  if (error) return { ok: false, error: missing(error) ? NOT_SET_UP : error.message };
  let ids = (Array.isArray(input?.memberIds) ? input.memberIds : []).filter(isUuid);
  if (groupId) ids = [...ids, ...(await groupPeople(groupId))];
  if (row.everyone) {
    const { data: all } = await db().from("members").select("id").eq("active", true);
    ids = (all || []).map((m) => m.id);
  }
  const rows = [...new Set([me.id, ...ids])].map((id) => ({ channel_id: ch.id, member_id: id, role: id === me.id ? "owner" : "member" }));
  await db().from("chat_members").upsert(rows, { onConflict: "channel_id,member_id", ignoreDuplicates: true });
  await ping(rows.map((r) => r.member_id), { c: ch.id, new: true });
  return { ok: true, id: ch.id };
}

export async function updateChannel(me, channelId, input) {
  const { ch, mine, error } = await access(me, channelId);
  if (error) return { ok: false, error };
  if (ch.kind !== "channel" || !canManage(me, ch, mine)) return { ok: false, error: "Only the channel's owner or an admin can change it." };
  const patch = {};
  if (input?.name !== undefined) {
    const name = slug(input.name);
    if (name.length < 2) return { ok: false, error: "Give the channel a name." };
    patch.name = name;
  }
  if (input?.topic !== undefined) patch.topic = clean(input.topic, 200);
  if (input?.archived !== undefined) patch.archived_at = input.archived ? new Date().toISOString() : null;
  const { error: e } = await db().from("chat_channels").update(patch).eq("id", ch.id);
  if (e) return { ok: false, error: e.message };
  await ping((await memberIdsOf(ch.id)).map((p) => p.member_id), { c: ch.id });
  return { ok: true };
}

export async function join(me, channelId) {
  const { ch, mine, error } = await access(me, channelId);
  if (error) return { ok: false, error };
  if (mine) return { ok: true };
  if (ch.kind !== "channel" || (ch.is_private && !isAdmin(me))) return { ok: false, error: "This channel is invite-only." };
  await db().from("chat_members").insert({ channel_id: ch.id, member_id: me.id });
  return { ok: true };
}

export async function leave(me, channelId) {
  const { ch, mine, error } = await access(me, channelId);
  if (error) return { ok: false, error };
  if (!mine) return { ok: true };
  if (ch.everyone || ch.group_id) return { ok: false, error: "Everyone in the team is in this channel — mute it instead." };
  await db().from("chat_members").delete().eq("channel_id", ch.id).eq("member_id", me.id);
  return { ok: true };
}

export async function setMuted(me, channelId, muted) {
  if (!isUuid(channelId)) return { ok: false, error: "Invalid request." };
  await db().from("chat_members").update({ muted: Boolean(muted) }).eq("channel_id", channelId).eq("member_id", me.id);
  return { ok: true };
}

/** Add people to a channel (its owner or admin) or a group DM (anyone in it). */
export async function addPeople(me, channelId, memberIds) {
  const { ch, mine, error } = await access(me, channelId);
  if (error) return { ok: false, error };
  if (ch.kind === "dm") return { ok: false, error: "Start a group message to add more people." };
  if (ch.kind === "channel" && !canManage(me, ch, mine)) return { ok: false, error: "Only the channel's owner or an admin can add people." };
  if (ch.kind === "group_dm" && !mine) return { ok: false, error: "You're not in this conversation." };
  const ids = [...new Set((Array.isArray(memberIds) ? memberIds : []).filter(isUuid))];
  if (!ids.length) return { ok: false, error: "Pick someone." };
  const { data: ok } = await db().from("members").select("id").in("id", ids).eq("active", true);
  await db().from("chat_members").upsert((ok || []).map((m) => ({ channel_id: ch.id, member_id: m.id })), { onConflict: "channel_id,member_id", ignoreDuplicates: true });
  await ping([...(await memberIdsOf(ch.id)).map((p) => p.member_id)], { c: ch.id, new: true });
  return { ok: true };
}

/** Open (or start) a DM with one person, or a group message with a few. Same rule as direct messages. */
export async function openDm(me, otherIds) {
  const ids = [...new Set((Array.isArray(otherIds) ? otherIds : [otherIds]).filter((id) => isUuid(id) && id !== me.id))];
  if (!ids.length) return { ok: false, error: "Pick someone." };
  if (ids.length > 8) return { ok: false, error: "Group messages are for up to 9 people — make a channel instead." };
  const allowed = new Set((await chatContacts(me)).map((c) => c.id));
  const blocked = ids.find((id) => !allowed.has(id));
  if (blocked) return { ok: false, error: "That person isn't active on LOOP any more." };
  if (ids.length === 1) {
    const key = [me.id, ids[0]].sort().join("_");
    const { data: found, error } = await db().from("chat_channels").select("id").eq("dm_key", key).maybeSingle();
    if (error) return { ok: false, error: missing(error) ? NOT_SET_UP : error.message };
    if (found) return { ok: true, id: found.id };
    const { data: ch, error: e } = await db().from("chat_channels").insert({ kind: "dm", dm_key: key, created_by: me.id }).select("id").single();
    if (e) {
      const { data: again } = await db().from("chat_channels").select("id").eq("dm_key", key).maybeSingle(); // two people opened it at once
      if (again) return { ok: true, id: again.id };
      return { ok: false, error: e.message };
    }
    await db().from("chat_members").insert([me.id, ids[0]].map((id) => ({ channel_id: ch.id, member_id: id })));
    return { ok: true, id: ch.id };
  }
  const { data: ch, error } = await db().from("chat_channels").insert({ kind: "group_dm", created_by: me.id }).select("id").single();
  if (error) return { ok: false, error: missing(error) ? NOT_SET_UP : error.message };
  await db().from("chat_members").insert([me.id, ...ids].map((id) => ({ channel_id: ch.id, member_id: id, role: id === me.id ? "owner" : "member" })));
  await ping([me.id, ...ids], { c: ch.id, new: true });
  return { ok: true, id: ch.id };
}

/** Options for the "new channel" form: brands and departments. */
export async function channelFormOptions() {
  const [{ data: brands }, { data: groups }] = await Promise.all([db().from("brands").select("id, name").order("name"), db().from("groups").select("id, name").order("name")]);
  return { brands: brands || [], groups: groups || [] };
}

/** Everyone active, for adding people to a channel. */
export async function allPeople() {
  const { data } = await db().from("members").select("id, name").eq("active", true).order("name");
  return data || [];
}
