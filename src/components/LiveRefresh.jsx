"use client";
// Keeps every open CRM tab up to date: when the server pings `crm-live` (someone completed a task, moved
// a post, answered a requirement…), this tab quietly reloads its data. Typing and open pop-ups are kept.
// If the tab was hidden, it catches up as soon as it's looked at again.
import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { noteChange, noteReload, openedOld } from "@/lib/pageCache";
import { createClient } from "@/lib/supabase/browser";

// Which kinds of change each page shows. A ping only reloads the page you're on if it shows that kind of
// thing — so finishing a task doesn't make everyone's chat, drive or bots page rebuild on the server.
// Pages not listed reload on any change (safe default). Popups (announcements, celebrations) and chats
// listen for their own pings and never reload the page.
const PAGE_SCOPES = [
  ["/tasks", ["tasks"]],
  ["/updates", ["tasks"]],
  ["/briefs", ["tasks"]],
  ["/team", ["tasks", "groups"]],
  ["/groups", ["groups"]],
  ["/calendar", ["calendar", "tasks"]],
  ["/sheet", ["calendar", "tasks"]],
  ["/brands", ["calendar", "tasks", "leads"]],
  ["/leads", ["leads", "meetings", "proposals"]],
  ["/cover", ["leads"]],
  ["/meetings", ["meetings", "leads"]],
  ["/requirements", ["requirements"]],
  ["/bots", ["bots", "proposals"]],
  ["/announcements", ["announcements"]],
  ["/chat", []],
  // Your Gmail: reads from Google on every load, so only when you open it again
  ["/mail", []],
  ["/dm", []],
  ["/messages", []],
  ["/drive", []],
  ["/library", []],
  ["/assets", []],
  ["/notes", []],
  ["/amigo", []],
  ["/feedback", []],
  // The live daily report rebuilds from every task, lead and meeting: open it again to see the latest
  ["/reports", []],
  // Laptops send new totals every 5 minutes, not on a ping
  ["/activity", []],
];
const HOME = ["tasks", "leads", "requirements", "meetings"];
const NEVER = ["announcements", "celebrations", "notifications", "clock"]; // handled by their popups and the bell

function shows(path, scope) {
  if (!scope || scope === "all") return true;
  if (NEVER.includes(scope)) return path.startsWith("/announcements") && scope === "announcements";
  if (path === "/") return HOME.includes(scope);
  const hit = PAGE_SCOPES.find(([p]) => path === p || path.startsWith(`${p}/`));
  return hit ? hit[1].includes(scope) : true;
}

/**
 * Is this change about me? A ping can name the people it concerns (a task: who does it, who gave it, who checks
 * it); everyone else's tab leaves it alone, unless that very task is open on it.
 */
function concerns(path, payload, meId) {
  if (!Array.isArray(payload?.to) || !meId) return true;
  return payload.to.includes(meId) || (payload.ids || []).some((id) => path.includes(id));
}

/** Other components (popups) hear the pings too, without opening a second connection. */
export function onLive(scopes, fn) {
  const h = (e) => scopes.includes(e.detail?.scope) && fn(e.detail);
  window.addEventListener("crm-live", h);
  return () => window.removeEventListener("crm-live", h);
}

export default function LiveRefresh({ meId = "" }) {
  const router = useRouter();
  const path = usePathname();
  const search = useSearchParams().toString();
  const url = search ? `${path}?${search}` : path;
  const here = useRef(path);
  const hereUrl = useRef(url);
  useEffect(() => {
    here.current = path;
    hereUrl.current = url;
    // Back on a page that changed while I was elsewhere: its kept copy is on screen, reload it quietly
    if (openedOld(url)) {
      noteReload(url);
      router.refresh();
    }
  }, [path, url, router]);
  const timer = useRef(null);
  const missed = useRef(false);

  useEffect(() => {
    const sb = createClient();
    const reload = ({ payload } = {}) => {
      window.dispatchEvent(new CustomEvent("crm-live", { detail: payload || {} }));
      // Pages kept from earlier that show this: reloaded when I go back to them (my own action already dropped them)
      if (!(meId && payload?.by === meId && document.hasFocus())) noteChange((p) => p !== here.current && shows(p, payload?.scope) && concerns(p, payload, meId));
      if (!shows(here.current, payload?.scope)) return; // this page doesn't show that kind of thing
      if (!concerns(here.current, payload, meId)) return; // someone else's work
      if (document.hidden) {
        missed.current = true;
        return;
      }
      // My own change while I'm looking at this tab: it already got the new page back from the action.
      // (A hidden tab or my other device still catches up.)
      if (meId && payload?.by === meId && document.hasFocus()) return;
      clearTimeout(timer.current);
      // A few changes often come together — reload once
      timer.current = setTimeout(() => {
        noteReload(hereUrl.current);
        router.refresh();
      }, 1500);
    };
    const ch = sb.channel("crm-live").on("broadcast", { event: "changed" }, reload).subscribe();
    let hiddenAt = 0;
    const onVisible = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        return;
      }
      // Back on the tab: catch up if something changed meanwhile (or it was away for a while)
      if (missed.current || (hiddenAt && Date.now() - hiddenAt > 15 * 60e3)) {
        missed.current = false;
        noteReload(hereUrl.current);
        router.refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVisible);
      sb.removeChannel(ch);
    };
  }, [router, meId]);

  return null;
}
