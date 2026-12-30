"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Logo from "@/components/Logo";
import Icon from "@/components/Icon";
import ClockButton from "@/components/ClockButton";
import PushSetup from "@/components/PushSetup";
import ConnectCalendar from "@/components/ConnectCalendar";
import ThemeToggle from "@/components/ThemeToggle";
import SwitchAccount from "@/components/SwitchAccount";

function Me({ initials, size = "h-10 w-10 text-xs" }) {
  return <span className={`grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-soft to-brand font-semibold text-white ${size}`}>{initials}</span>;
}

/** Name, notifications, calendar, theme, switch account and sign out — the phone sheet and the desktop menu share it. */
function ProfileBody({ name, initials, roleLabel, calendar, domain, theme, showTheme }) {
  return (
    <>
      <div className="flex items-center gap-3">
        <Me initials={initials} size="h-12 w-12 text-sm" />
        <div className="min-w-0">
          <div className="truncate text-base font-medium">{name}</div>
          <div className="truncate text-xs text-muted">{roleLabel}</div>
        </div>
      </div>
      <div className="mt-5 flex flex-col gap-2">
        <PushSetup variant="row" />
        {showTheme && <ThemeToggle initial={theme} variant="row" />}
        {calendar !== null && (
          <div className="flex items-center gap-3 rounded-2xl bg-panel-2 px-4 py-3">
            <Icon name="calendar" size={18} className={calendar ? "text-emerald-400" : "text-brand"} />
            <span className="flex-1 text-sm">{calendar ? "Calendar connected" : "Connect your calendar"}</span>
            {calendar ? (
              <Icon name="check" size={16} className="text-emerald-400" />
            ) : (
              <ConnectCalendar domain={domain} className="text-sm font-medium text-brand">
                Connect
              </ConnectCalendar>
            )}
          </div>
        )}
        <SwitchAccount domain={domain} />
        <form action="/auth/signout" method="post">
          <button className="flex w-full items-center gap-3 rounded-2xl bg-panel-2 px-4 py-3 text-left text-sm text-rose-400">
            <Icon name="logout" size={18} />
            Sign out
          </button>
        </form>
      </div>
    </>
  );
}

// Close a menu whenever the page changes
function useOpen() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const [seen, setSeen] = useState(path);
  if (seen !== path) {
    setSeen(path);
    setOpen(false);
  }
  return [open, setOpen];
}

/** Phone header: logo on the left, notifications + profile on the right (profile opens a sheet). */
export default function MobileHeader(props) {
  const [open, setOpen] = useOpen();
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <>
      <header className="sticky top-0 z-30 bg-bg/70 pt-[env(safe-area-inset-top)] backdrop-blur-xl md:hidden">
        <div className="flex h-16 items-center gap-2 px-4">
          <div className="flex-1">
            <Logo />
          </div>
          {props.clock && <ClockButton since={props.clock.since} until={props.clock.until} onBreak={props.clock.onBreak} />}
          <PushSetup variant="bell" unread={props.unread} />
          <button onClick={() => setOpen(true)} aria-label="Profile">
            <Me initials={props.initials} />
          </button>
        </div>
      </header>

      {open && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true">
          <button aria-label="Close" onClick={() => setOpen(false)} className="absolute inset-0 bg-ink/30 backdrop-blur-sm" />
          <div className="rise absolute inset-x-0 bottom-0 max-h-[85svh] overflow-y-auto rounded-t-[32px] bg-panel px-5 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-3">
            <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-ink/15" />
            <ProfileBody {...props} showTheme />
          </div>
        </div>
      )}
    </>
  );
}

/** Desktop top bar, far right: your avatar; opens the profile menu (notifications, calendar, theme, sign out). */
export function AvatarMenu(props) {
  const [open, setOpen] = useOpen();
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-label="Profile" className="flex h-9 items-center gap-2 rounded-lg border border-line bg-panel-2 pl-1 pr-2.5 text-[13px] transition hover:bg-panel-3">
        <Me initials={props.initials} size="h-7 w-7 text-[10px] rounded-md" />
        <span className="max-w-[8rem] truncate">{props.name.split(" ")[0]}</span>
        <Icon name="chevron" size={13} className="text-muted" />
      </button>
      {open && (
        <>
          <button aria-label="Close" onClick={() => setOpen(false)} className="fixed inset-0 z-30 cursor-default" />
          <div className="rise pop absolute right-0 top-14 z-40 w-80 p-5">
            <ProfileBody {...props} showTheme />
          </div>
        </>
      )}
    </div>
  );
}
