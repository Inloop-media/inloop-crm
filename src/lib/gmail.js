import "server-only";
// Sends one email from a member's own Gmail (gmail.send permission from "Connect Gmail").
import { accessToken, CalendarError } from "@/lib/google";

const b64 = (buf) => Buffer.from(buf).toString("base64");
const b64url = (s) => Buffer.from(s).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
// Non-English subjects / names need encoding in mail headers
const word = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const clean = (s) => String(s || "").replace(/[\r\n]+/g, " ").trim();
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const wrap = (s) => s.replace(/.{1,76}/g, "$&\r\n");

/** files: [{ name, type, data: Buffer }]. Returns { id, threadId }. Throws CalendarError (reconnect) if Gmail isn't allowed. */
export async function sendGmail(memberId, { fromName, fromEmail, to, cc = [], subject, text, files = [], threadId = null, inReplyTo = null }) {
  const token = await accessToken(memberId);
  const boundary = `inloop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const alt = `${boundary}-alt`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.55;color:#111">${esc(text).replace(/\r?\n/g, "<br>")}</div>`;
  const parts = [
    `From: ${word(clean(fromName))} <${clean(fromEmail)}>`,
    `To: ${to.map(clean).join(", ")}`,
    ...(cc.length ? [`Cc: ${cc.map(clean).join(", ")}`] : []),
    `Subject: ${word(clean(subject))}`,
    ...(inReplyTo ? [`In-Reply-To: ${clean(inReplyTo)}`, `References: ${clean(inReplyTo)}`] : []),
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    `--${alt}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(b64(text)),
    `--${alt}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(b64(html)),
    `--${alt}--`,
    ...files.flatMap((f) => [
      `--${boundary}`,
      `Content-Type: ${clean(f.type) || "application/octet-stream"}; name="${word(clean(f.name).replace(/"/g, ""))}"`,
      `Content-Disposition: attachment; filename="${word(clean(f.name).replace(/"/g, ""))}"`,
      "Content-Transfer-Encoding: base64",
      "",
      wrap(b64(f.data)),
    ]),
    `--${boundary}--`,
  ];
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: b64url(parts.join("\r\n")), ...(threadId ? { threadId } : {}) }),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 || res.status === 401) throw new CalendarError("Gmail isn't connected for sending yet — connect it again.", { reconnect: true });
  if (!res.ok) throw new CalendarError(`Gmail didn't send it (${data.error?.message || res.status}).`);
  return { id: data.id, threadId: data.threadId };
}

const unb64 = (s) => Buffer.from(String(s || "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
const header = (m, name) => (m.payload?.headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || "";
/** The plain text of a message (or its HTML with the tags taken out). */
function bodyOf(part) {
  const all = [];
  const walk = (p) => (p ? (all.push(p), (p.parts || []).forEach(walk)) : null);
  walk(part);
  const plain = all.find((p) => p.mimeType === "text/plain" && p.body?.data);
  if (plain) return unb64(plain.body.data);
  const html = all.find((p) => p.mimeType === "text/html" && p.body?.data);
  return html
    ? unb64(html.body.data)
        .replace(/<(br|\/p|\/div)[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#39;/g, "'")
        .replace(/&quot;/g, '"')
    : "";
}
/** The HTML version of a message, if it has one (shown in a locked-down frame on the Mail page). */
function htmlOf(part) {
  const all = [];
  const walk = (p) => (p ? (all.push(p), (p.parts || []).forEach(walk)) : null);
  walk(part);
  const html = all.find((p) => p.mimeType === "text/html" && p.body?.data);
  return html ? unb64(html.body.data) : "";
}
// The new part of a reply, without the quoted earlier mail underneath
const fresh = (t) =>
  t
    .split(/\r?\n(?:On .{5,200}wrote:|-{2,} ?Original Message|From: .+\r?\nSent: )/)[0]
    .split(/\r?\n>/)[0]
    .trim()
    .slice(0, 8000);

/**
 * One Gmail thread the CRM started, from the sender's mailbox: [{ id, from, mine, at, text, files, messageId }].
 * null if it can't be read (no read permission yet / thread deleted).
 */
export async function readThread(memberId, threadId, myAddress) {
  let token;
  try {
    token = await accessToken(memberId);
  } catch {
    return null;
  }
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=full`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return null;
  const data = await res.json().catch(() => ({}));
  const me = String(myAddress || "").toLowerCase();
  return (data.messages || []).map((m) => {
    const from = header(m, "From");
    const files = [];
    const walk = (p) => (p ? (p.filename && files.push(p.filename), (p.parts || []).forEach(walk)) : null);
    walk(m.payload);
    return {
      id: m.id,
      from: from.replace(/\s*<.*>$/, "").replace(/"/g, "") || from,
      email: (from.match(/<([^>]+)>/)?.[1] || from).trim().toLowerCase(),
      mine: (m.labelIds || []).includes("SENT") || (me && from.toLowerCase().includes(me)),
      at: new Date(Number(m.internalDate) || Date.now()).toISOString(),
      text: fresh(bodyOf(m.payload)) || m.snippet || "",
      files,
      messageId: header(m, "Message-ID"),
      to: header(m, "To"),
      cc: header(m, "Cc"),
      html: htmlOf(m.payload).slice(0, 400000),
      subject: header(m, "Subject"),
    };
  });
}

async function gmailGet(token, path) {
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
  if (!res) throw new CalendarError("Couldn't reach Gmail — try again.");
  if (res.status === 401 || res.status === 403) throw new CalendarError("Connect Gmail again so the CRM can show your inbox.", { reconnect: true });
  if (!res.ok) throw new CalendarError(`Gmail didn't answer (${res.status}).`);
  return res.json();
}

export const MAIL_BOXES = [
  { id: "inbox", label: "Inbox", q: "in:inbox" },
  { id: "unread", label: "Unread", q: "in:inbox is:unread" },
  { id: "starred", label: "Starred", q: "is:starred" },
  { id: "sent", label: "Sent", q: "in:sent" },
  { id: "all", label: "All mail", q: "" },
];

/** A page of your own Gmail conversations (25), newest first: one line each. */
export async function listMail(memberId, { box = "inbox", search = "", pageToken = "" } = {}) {
  const token = await accessToken(memberId);
  const q = [MAIL_BOXES.find((b) => b.id === box)?.q ?? "in:inbox", search].filter(Boolean).join(" ");
  const qs = new URLSearchParams({ maxResults: "25", ...(q ? { q } : {}), ...(pageToken ? { pageToken } : {}) });
  const list = await gmailGet(token, `threads?${qs}`);
  const meta = "format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=To";
  const threads = await Promise.all(
    (list.threads || []).map(async (t) => {
      const d = await gmailGet(token, `threads/${t.id}?${meta}`).catch(() => null);
      const msgs = d?.messages || [];
      const last = msgs.at(-1) || {};
      // Show the other person: for a thread you started, who it went to
      const lastIn = [...msgs].reverse().find((m) => !(m.labelIds || []).includes("SENT"));
      const who = lastIn ? header(lastIn, "From") : `To: ${header(msgs[0] || {}, "To")}`;
      return {
        id: t.id,
        subject: header(msgs[0] || {}, "Subject") || "(no subject)",
        who: who.replace(/\s*<.*>$/, "").replace(/"/g, "") || who,
        email: (who.match(/<([^>]+)>/)?.[1] || who.replace(/^To:\s*/, "")).trim().toLowerCase(),
        snippet: (last.snippet || t.snippet || "").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"),
        at: new Date(Number(last.internalDate) || Date.now()).toISOString(),
        unread: msgs.some((m) => (m.labelIds || []).includes("UNREAD")),
        starred: msgs.some((m) => (m.labelIds || []).includes("STARRED")),
        count: msgs.length,
      };
    })
  );
  return { threads, next: list.nextPageToken || "" };
}

/** One of your own conversations, whole (like readThread, but throws so the page can say why). */
export async function openMail(memberId, threadId, myAddress) {
  await accessToken(memberId);
  const t = await readThread(memberId, threadId, myAddress);
  if (!t) throw new CalendarError("Couldn't open this email — connect Gmail again.", { reconnect: true });
  return t;
}
