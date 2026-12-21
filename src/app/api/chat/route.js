// Chat files and messages go through here instead of a server action: Next runs actions one at a time and drops
// the waiting ones when the address changes, so opening another chat while a file was uploading lost the message.
import { getCurrentMember } from "@/lib/auth";
import * as chat from "@/lib/teamChat";

export const runtime = "nodejs";

const no = (error, status = 400) => Response.json({ ok: false, error }, { status });

export async function POST(request) {
  // Only from the CRM's own pages
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) return no("Not allowed.", 403);
  const me = await getCurrentMember();
  if (!me) return no("You're signed out. Reload the page and sign in again.", 401);
  const b = await request.json().catch(() => null);
  if (b?.op === "upload") return Response.json(await chat.uploadUrl(me, b.channelId, b.name, b.size));
  if (b?.op === "send") return Response.json(await chat.send(me, b.channelId, b.input || {}));
  return no("Invalid request.");
}
