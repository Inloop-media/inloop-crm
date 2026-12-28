import "server-only";
import { db } from "@/lib/supabase/server";
import { pingLive } from "@/lib/live";

// The bell's list. pushTo (lib/push.js) keeps a copy of every notification here, so it can still be read after
// the pop-up on the phone or laptop is gone. Until migration 052 has run, everything here quietly does nothing.

export const PAGE = 30;
const KEEP_DAYS = 60;
// Chat has its own unread number, and a "Test" isn't news
const NOT_KEPT = /^(chat|dm|test)-/;

/** Keeps one notification for each of these people and tells their open tabs. Never throws. */
export async function keepNotification(memberIds, { title, body, url, tag }) {
  if (!memberIds.length || NOT_KEPT.test(tag || "")) return;
  try {
    const { error } = await db()
      .from("notifications")
      .insert(memberIds.map((id) => ({ member_id: id, title: String(title || "").slice(0, 300), body: String(body || "").slice(0, 500), url: url || "/" })));
    if (error) return console.error("Notification not kept:", error.message);
    pingLive("notifications", () => ({ to: memberIds }));
  } catch (err) {
    console.error("Notification not kept:", err);
  }
}

/** What the member hasn't opened yet: [{ id, url }], newest first (the badge stops at 99+). */
export async function unreadNotifications(memberId) {
  const { data } = await db().from("notifications").select("id, url").eq("member_id", memberId).is("read_at", null).order("created_at", { ascending: false }).limit(100);
  return data || [];
}

/** One page of the list, newest first; `before` is the created_at of the last one already shown. */
export async function listNotifications(memberId, before = "") {
  let q = db().from("notifications").select("id, title, body, url, created_at, read_at").eq("member_id", memberId).order("created_at", { ascending: false }).limit(PAGE + 1);
  if (before) q = q.lt("created_at", before);
  const { data, error } = await q;
  if (error?.code === "PGRST205" || error?.code === "42P01") return { items: [], more: false }; // before migration 052
  if (error) throw error;
  return { items: data.slice(0, PAGE), more: data.length > PAGE };
}

/** Marks these as read, or all of them when no ids are given. */
export async function readNotifications(memberId, ids = null) {
  let q = db().from("notifications").update({ read_at: new Date().toISOString() }).eq("member_id", memberId).is("read_at", null);
  if (ids) q = q.in("id", ids);
  const { error } = await q;
  return !error;
}

/** Daily tidy-up, so the table stays small. */
export async function clearOldNotifications(now = Date.now()) {
  await db()
    .from("notifications")
    .delete()
    .lt("created_at", new Date(now - KEEP_DAYS * 24 * 3600e3).toISOString());
}
