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
export async function sendGmail(memberId, { fromName, fromEmail, to, cc = [], subject, text, files = [] }) {
  const token = await accessToken(memberId);
  const boundary = `inloop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const alt = `${boundary}-alt`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.55;color:#111">${esc(text).replace(/\r?\n/g, "<br>")}</div>`;
  const parts = [
    `From: ${word(clean(fromName))} <${clean(fromEmail)}>`,
    `To: ${to.map(clean).join(", ")}`,
    ...(cc.length ? [`Cc: ${cc.map(clean).join(", ")}`] : []),
    `Subject: ${word(clean(subject))}`,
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
    body: JSON.stringify({ raw: b64url(parts.join("\r\n")) }),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 || res.status === 401) throw new CalendarError("Gmail isn't connected for sending yet — connect it again.", { reconnect: true });
  if (!res.ok) throw new CalendarError(`Gmail didn't send it (${data.error?.message || res.status}).`);
  return { id: data.id, threadId: data.threadId };
}
