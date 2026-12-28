import { getCurrentMember } from "@/lib/auth";
import { listNotifications, readNotifications, unreadNotifications } from "@/lib/notifications";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const noStore = { headers: { "Cache-Control": "no-store" } };

/** The signed-in member's own notifications. ?before=<created_at> gives the next, older page. */
export async function GET(request) {
  const me = await getCurrentMember();
  if (!me) return Response.json({ ok: false }, { status: 401 });
  const before = new URL(request.url).searchParams.get("before") || "";
  if (before && Number.isNaN(Date.parse(before))) return Response.json({ ok: false }, { status: 400 });
  try {
    const [page, unread] = await Promise.all([listNotifications(me.id, before), before ? null : unreadNotifications(me.id)]);
    return Response.json({ ok: true, ...page, ...(unread ? { unread } : {}) }, noStore);
  } catch (err) {
    console.error("Notifications:", err.message);
    return Response.json({ ok: false }, { status: 500 });
  }
}

/** Mark as read: { ids: [...] } or { all: true }. Only ever touches the member's own. */
export async function POST(request) {
  const me = await getCurrentMember();
  if (!me) return Response.json({ ok: false }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const ids = Array.isArray(body?.ids) ? body.ids.filter((id) => UUID.test(id)).slice(0, 100) : [];
  if (body?.all !== true && !ids.length) return Response.json({ ok: false }, { status: 400 });
  const ok = await readNotifications(me.id, body.all === true ? null : ids);
  return Response.json({ ok }, { status: ok ? 200 : 500 });
}
