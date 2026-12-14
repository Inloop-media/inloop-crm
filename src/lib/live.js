import "server-only";
import { after } from "next/server";
import { getCurrentMember } from "@/lib/auth";

// Live updates: after anything changes (a task, a calendar post, a requirement, a lead), the server sends
// a "changed" ping on the Supabase Realtime channel `crm-live`. Every open CRM tab listens (LiveRefresh)
// and reloads its data. The ping only says what kind of thing changed — never the data itself; each tab
// reloads through its own permission-checked page.

export const LIVE_CHANNEL = "crm-live";

/**
 * scope: "tasks" | "calendar" | "requirements" | "leads" | "meetings" | … — sent after the response.
 * who (optional): () => { to: [memberId], ids: [taskId] } — only these people's tabs reload, plus any tab that has
 * one of `ids` open. Worked out after the response, so it never slows the action. Left out (or if it fails):
 * every tab that shows this kind of thing reloads. `who` giving false: nobody's does.
 */
export function pingLive(scope = "all", who = null) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  // Who made the change: their own tab already has the new page (from the action), so it skips the ping
  const by = getCurrentMember()
    .then((m) => m?.id || null)
    .catch(() => null);
  const send = async () => {
    const only = who ? await Promise.resolve().then(who).catch(() => null) : null;
    if (only === false) return; // it concerns nobody's screen
    const target = only?.to?.length ? { to: only.to, ids: only.ids || [] } : {};
    return fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ topic: LIVE_CHANNEL, event: "changed", payload: { scope, by: await by, at: Date.now(), ...target } }] }),
    }).catch(() => {});
  };
  try {
    after(send);
  } catch {
    send();
  }
}
