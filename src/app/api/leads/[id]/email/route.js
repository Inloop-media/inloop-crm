// Sends an email to a lead from the signed-in person's own Gmail, with files, and keeps it on the lead's history.
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentMember } from "@/lib/auth";
import { addEvents } from "@/lib/leads";
import { canSeeLead } from "@/lib/permissions";
import { db } from "@/lib/supabase/server";
import { readThread, sendGmail } from "@/lib/gmail";
import { CalendarError } from "@/lib/google";
import { pingLive } from "@/lib/live";

// Vercel takes up to 4.5 MB per request, so files together stay under 4 MB
const MAX_FILES = 4 * 1024 * 1024;
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const list = (v) => [...new Set(String(v || "").split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
const fail = (error, status = 400, extra = {}) => NextResponse.json({ ok: false, error, ...extra }, { status });

export async function POST(request, { params }) {
  const me = await getCurrentMember();
  if (!me) return fail("Sign in again.", 401);
  const { id } = await params;
  const { data: lead } = await db().from("leads").select("id, assigned_to, email").eq("id", id).maybeSingle();
  if (!lead || !canSeeLead(me, lead)) return fail("Lead not found.", 404);
  if (!me.gmail_connected_at) return fail("Connect your Gmail first.", 400, { reconnect: true });

  const form = await request.formData().catch(() => null);
  if (!form) return fail("Couldn't read the email — try again.");
  const to = list(form.get("to"));
  const cc = list(form.get("cc"));
  let subject = String(form.get("subject") || "").trim().slice(0, 300);
  // A reply goes into the same Gmail thread — only from the mailbox that started it
  const threadId = String(form.get("thread_id") || "").trim() || null;
  let inReplyTo = null;
  if (threadId) {
    const { data: own } = await db().from("lead_events").select("id").eq("lead_id", lead.id).eq("type", "email_sent").eq("actor_id", me.id).contains("data", { thread_id: threadId }).limit(1);
    if (!own?.length) return fail("Only the person who sent this email can reply in it.", 403);
    const thread = await readThread(me.id, threadId, me.gmail_address || me.email);
    if (!thread) return fail("Couldn't open this email in Gmail — connect Gmail again.", 400, { reconnect: true });
    const last = thread.at(-1);
    inReplyTo = last?.messageId || null;
    const base = thread[0]?.subject || subject;
    subject = /^re:/i.test(base) ? base : `Re: ${base}`;
  }
  const text = String(form.get("body") || "").trim().slice(0, 50000);
  if (!to.length) return fail("Add who it goes to.");
  const bad = [...to, ...cc].find((e) => !EMAIL.test(e));
  if (bad) return fail(`"${bad}" isn't an email address.`);
  if (to.length + cc.length > 20) return fail("Up to 20 people per email.");
  if (!subject) return fail("Add a subject.");
  if (!text) return fail("Write the email.");

  const files = [];
  let size = 0;
  for (const f of form.getAll("files")) {
    if (!f || typeof f === "string" || !f.size) continue;
    size += f.size;
    if (size > MAX_FILES) return fail("Files together can be up to 4 MB — share bigger ones as a Drive link.");
    files.push({ name: f.name || "file", type: f.type, data: Buffer.from(await f.arrayBuffer()) });
  }

  let sent;
  try {
    sent = await sendGmail(me.id, { fromName: me.name, fromEmail: me.gmail_address || me.email, to, cc, subject, text, files, threadId, inReplyTo });
  } catch (e) {
    if (e instanceof CalendarError) return fail(e.message, 400, { reconnect: e.reconnect });
    console.error("Gmail send failed:", e);
    return fail("Gmail didn't send it — try again.", 500);
  }
  await addEvents(lead.id, me.id, [
    { type: "email_sent", data: { from: me.gmail_address || me.email, to, cc, subject, body: text.slice(0, 5000), files: files.map((f) => f.name), gmail_id: sent.id, thread_id: sent.threadId, ...(threadId ? { reply: true } : {}) } },
  ]);
  revalidatePath(`/leads/${lead.id}`);
  pingLive("leads");
  return NextResponse.json({ ok: true });
}
