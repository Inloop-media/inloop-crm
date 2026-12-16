// Send a new email or a reply from your own Gmail (the Mail page). Lead emails go through /api/leads/[id]/email.
import { NextResponse } from "next/server";
import { getCurrentMember } from "@/lib/auth";
import { readThread, sendGmail } from "@/lib/gmail";
import { CalendarError } from "@/lib/google";

const MAX_FILES = 4 * 1024 * 1024;
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const list = (v) => [...new Set(String(v || "").split(/[,;\s]+/).map((e) => e.trim().replace(/^.*<|>$/g, "").toLowerCase()).filter(Boolean))];
const fail = (error, status = 400, extra = {}) => NextResponse.json({ ok: false, error, ...extra }, { status });

export async function POST(request) {
  const me = await getCurrentMember();
  if (!me) return fail("Sign in again.", 401);
  if (!me.gmail_connected_at) return fail("Connect your Gmail first.", 400, { reconnect: true });
  const form = await request.formData().catch(() => null);
  if (!form) return fail("Couldn't read the email — try again.");
  const to = list(form.get("to"));
  const cc = list(form.get("cc"));
  let subject = String(form.get("subject") || "").trim().slice(0, 300);
  const text = String(form.get("body") || "").trim().slice(0, 50000);
  const threadId = String(form.get("thread_id") || "").trim() || null;
  if (!to.length) return fail("Add who it goes to.");
  const bad = [...to, ...cc].find((e) => !EMAIL.test(e));
  if (bad) return fail(`"${bad}" isn't an email address.`);
  if (to.length + cc.length > 30) return fail("Up to 30 people per email.");
  if (!text) return fail("Write the email.");

  let inReplyTo = null;
  if (threadId) {
    const thread = await readThread(me.id, threadId, me.gmail_address || me.email);
    if (!thread) return fail("Couldn't open this email in Gmail — connect Gmail again.", 400, { reconnect: true });
    inReplyTo = thread.at(-1)?.messageId || null;
    const base = thread[0]?.subject || subject;
    subject = /^re:/i.test(base) ? base : `Re: ${base}`;
  }
  if (!subject) return fail("Add a subject.");

  const files = [];
  let size = 0;
  for (const f of form.getAll("files")) {
    if (!f || typeof f === "string" || !f.size) continue;
    size += f.size;
    if (size > MAX_FILES) return fail("Files together can be up to 4 MB — share bigger ones as a Drive link.");
    files.push({ name: f.name || "file", type: f.type, data: Buffer.from(await f.arrayBuffer()) });
  }
  try {
    await sendGmail(me.id, { fromName: me.name, fromEmail: me.gmail_address || me.email, to, cc, subject, text, files, threadId, inReplyTo });
  } catch (e) {
    if (e instanceof CalendarError) return fail(e.message, 400, { reconnect: e.reconnect });
    console.error("Gmail send failed:", e);
    return fail("Gmail didn't send it — try again.", 500);
  }
  return NextResponse.json({ ok: true });
}
