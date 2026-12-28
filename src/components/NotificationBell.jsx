"use client";

// The bell in the top bar: a number for what you haven't opened, and the list of everything the CRM told you.
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { onLive } from "@/components/LiveRefresh";
import { ago } from "@/lib/format";

const markRead = (what) => fetch("/api/notifications", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(what) }).catch(() => {});

// "/leads/<id>#proposal" → "/leads/<id>". Only pages about one thing: opening Overview doesn't mean you read it all.
const pageOf = (url) => url.split(/[?#]/)[0];
const aboutOneThing = (path) => /^\/(tasks|leads)\/[\w-]{20,}$/.test(path);

/**
 *   initial   unread ones from the server: [{ id, url }]
 *   pushOn    this device gets pop-ups (otherwise a red dot reminds you to turn them on)
 *   children  the pop-up settings for this device, shown at the foot
 */
export default function NotificationBell({ initial = [], variant = "bell", pushOn = true, children }) {
  const router = useRouter();
  const path = usePathname();
  const box = useRef(null);
  const missed = useRef(false);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(initial);
  const [items, setItems] = useState(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  // The menu reloaded with newer numbers from the server
  const [from, setFrom] = useState(initial);
  if (from !== initial) {
    setFrom(initial);
    setUnread(initial);
  }
  // Another page: close the list
  const [at, setAt] = useState(path);
  if (at !== path) {
    setAt(path);
    setOpen(false);
  }

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      const json = await res.json();
      if (!json.ok) throw new Error();
      setItems(json.items);
      setMore(json.more);
      setUnread(json.unread);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  const seen = useCallback((ids) => {
    if (!ids.length) return;
    setUnread((u) => u.filter((n) => !ids.includes(n.id)));
    setItems((l) => l && l.map((n) => (ids.includes(n.id) ? { ...n, read_at: n.read_at || new Date().toISOString() } : n)));
    markRead({ ids });
  }, []);

  // A new one arrived. The phone and laptop bars each have a bell; only the one on screen asks the server.
  useEffect(() => {
    const get = () => {
      if (document.hidden) missed.current = true;
      else if (box.current?.getClientRects().length) load();
    };
    const off = onLive(["notifications"], (p) => p.to && get());
    const onVisible = () => {
      if (document.hidden || !missed.current) return;
      missed.current = false;
      get();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      off();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  // Opened the task or lead itself (from a pop-up, a link, anywhere): its notifications are read
  const here = aboutOneThing(path) ? unread.filter((n) => pageOf(n.url) === path).map((n) => n.id).join() : "";
  useEffect(() => {
    if (!here || !box.current?.getClientRects().length) return;
    const t = setTimeout(() => seen(here.split(",")), 800);
    return () => clearTimeout(t);
  }, [here, seen]);

  // Tap outside or Escape closes it
  useEffect(() => {
    if (!open) return;
    const down = (e) => !box.current?.contains(e.target) && setOpen(false);
    const key = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const older = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/notifications?before=${encodeURIComponent(items[items.length - 1].created_at)}`, { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        setItems((l) => [...l, ...json.items.filter((n) => !l.some((o) => o.id === n.id))]);
        setMore(json.more);
      }
    } catch {
    } finally {
      setBusy(false);
    }
  };
  const readAll = () => {
    setUnread([]);
    setItems((l) => l && l.map((n) => ({ ...n, read_at: n.read_at || new Date().toISOString() })));
    markRead({ all: true });
  };
  const go = (n) => {
    if (!n.read_at) seen([n.id]);
    setOpen(false);
    router.push(n.url);
  };

  const n = unread.length;
  const desktop = variant === "circle";
  return (
    // On phones the list spans the header, so the header (not this box) positions it
    <div ref={box} className={desktop ? "relative" : ""}>
      <button
        onClick={() => {
          if (!open) load();
          setOpen(!open);
        }}
        title="Notifications"
        aria-label={n ? `Notifications, ${n} new` : "Notifications"}
        aria-expanded={open}
        className={`relative grid place-items-center transition ${desktop ? "h-9 w-9 rounded-lg border border-line bg-panel-2 text-muted hover:text-ink" : `h-10 w-10 rounded-full ${open ? "bg-panel-2 text-ink" : "text-muted hover:bg-panel-2 hover:text-ink"}`}`}
      >
        <Icon name="bell" size={17} />
        {n > 0 ? (
          <span className={`absolute min-w-[18px] rounded-full bg-brand px-1 text-center text-[10px] font-semibold leading-[18px] tabular-nums text-white ring-2 ring-panel ${desktop ? "-right-1.5 -top-1.5" : "-right-0.5 -top-0.5"}`}>{n > 99 ? "99+" : n}</span>
        ) : (
          !pushOn && <span className={`absolute h-2 w-2 rounded-full bg-brand ring-2 ring-panel ${desktop ? "right-1.5 top-1.5" : "right-2 top-2"}`} />
        )}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className={`rise pop absolute z-40 flex flex-col overflow-hidden ${desktop ? "right-0 top-12 w-[24rem]" : "inset-x-3 top-[calc(100%-4px)]"}`}>
          <div className="flex items-center justify-between px-5 pb-3 pt-4">
            <span className="text-[15px] font-semibold">Notifications</span>
            {n > 0 && (
              <button onClick={readAll} className="text-xs text-muted hover:text-ink">
                Mark all as read
              </button>
            )}
          </div>
          <div className="max-h-[min(55svh,30rem)] overflow-y-auto overscroll-contain px-2 pb-2">
            {items?.map((it) => (
              <button key={it.id} onClick={() => go(it)} className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-panel-2">
                <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${it.read_at ? "" : "bg-brand"}`} />
                <span className="min-w-0 flex-1">
                  <span className={`line-clamp-2 text-[13.5px] leading-snug ${it.read_at ? "text-muted" : "font-medium"}`}>{it.title}</span>
                  {it.body && <span className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted">{it.body}</span>}
                </span>
                <span className="mt-0.5 shrink-0 text-[11px] text-muted">{ago(it.created_at)}</span>
              </button>
            ))}
            {more && (
              <button onClick={older} disabled={busy} className="w-full rounded-xl py-2.5 text-center text-xs text-muted hover:bg-panel-2 hover:text-ink">
                {busy ? "Loading…" : "Show older"}
              </button>
            )}
            {!items && !failed && <p className="px-3 py-8 text-center text-[13px] text-muted">Loading…</p>}
            {items?.length === 0 && !failed && <p className="px-3 py-8 text-center text-[13px] text-muted">Nothing yet. New tasks and updates will show here.</p>}
            {failed && (
              <p className="px-3 py-6 text-center text-[13px] text-muted">
                Couldn’t load notifications.{" "}
                <button onClick={load} className="font-medium text-brand">
                  Try again
                </button>
              </p>
            )}
          </div>
          <div className="border-t border-line px-5 py-3.5">{children}</div>
        </div>
      )}
    </div>
  );
}
