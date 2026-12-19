"use server";

import { requireMember } from "@/lib/auth";
import * as chat from "@/lib/teamChat";

// Chat: every call checks who's asking; the rules live in lib/teamChat.

export async function loadSidebar() {
  return chat.sidebar(await requireMember());
}

/** `read`: it's on their screen, so it's marked read in the same call (a separate one could get lost). */
export async function loadChannel(channelId, read = false) {
  const me = await requireMember();
  const r = await chat.openChannel(me, channelId);
  if (read && r.ok && r.joined) await chat.markRead(me, channelId);
  return r;
}

export async function loadThread(parentId) {
  return chat.openThread(await requireMember(), parentId);
}

export async function readChannel(channelId) {
  await chat.markRead(await requireMember(), channelId);
  return { ok: true };
}

export async function chatUploadUrl(channelId, name, size) {
  return chat.uploadUrl(await requireMember(), channelId, name, size);
}

export async function sendChat(channelId, input) {
  return chat.send(await requireMember(), channelId, input || {});
}

export async function editChat(messageId, body) {
  return chat.editMessage(await requireMember(), messageId, body);
}

export async function deleteChat(messageId) {
  return chat.deleteMessage(await requireMember(), messageId);
}

export async function reactChat(messageId, emoji) {
  return chat.toggleReaction(await requireMember(), messageId, emoji);
}

export async function pinChat(messageId) {
  return chat.togglePin(await requireMember(), messageId);
}

export async function loadPins(channelId) {
  return chat.pinnedMessages(await requireMember(), channelId);
}

export async function remindChat(messageId, when) {
  return chat.remindMe(await requireMember(), messageId, when);
}

export async function loadReminders() {
  return { ok: true, reminders: await chat.reminders(await requireMember()) };
}

export async function doneReminder(id) {
  return chat.finishReminder(await requireMember(), id);
}

export async function searchChat(q) {
  return { ok: true, hits: await chat.search(await requireMember(), q) };
}

export async function findTasks(q) {
  return { ok: true, tasks: await chat.taskChoices(await requireMember(), q) };
}

export async function browseChannels() {
  return { ok: true, channels: await chat.browse(await requireMember()) };
}

export async function joinChannel(channelId) {
  return chat.join(await requireMember(), channelId);
}

export async function leaveChannel(channelId) {
  return chat.leave(await requireMember(), channelId);
}

export async function muteChannel(channelId, muted) {
  return chat.setMuted(await requireMember(), channelId, muted);
}

export async function newChannel(input) {
  return chat.createChannel(await requireMember(), input);
}

export async function editChannel(channelId, input) {
  return chat.updateChannel(await requireMember(), channelId, input);
}

export async function addToChannel(channelId, memberIds) {
  return chat.addPeople(await requireMember(), channelId, memberIds);
}

export async function startDm(memberIds) {
  return chat.openDm(await requireMember(), memberIds);
}

export async function peopleForDm() {
  return { ok: true, people: await chat.dmPeople(await requireMember()) };
}

export async function channelOptions() {
  const me = await requireMember();
  const [opts, people] = await Promise.all([chat.channelFormOptions(), chat.allPeople()]);
  return { ok: true, ...opts, people: people.filter((p) => p.id !== me.id) };
}
