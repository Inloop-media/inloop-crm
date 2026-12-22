import Link from "next/link";
import Icon from "@/components/Icon";
import SheetLock from "@/components/SheetLock";
import { requireMember } from "@/lib/auth";
import { sheetState } from "@/lib/contentSheet";
import { canLockCalendar } from "@/lib/permissions";

export const metadata = { title: "Google Sheet" };
export const maxDuration = 120; // a big first lock updates many posts and their tasks

export default async function CalendarSheetPage() {
  await requireMember(canLockCalendar);
  const state = await sheetState().catch(() => null);
  return (
    <div className="page">
      <header className="rise">
        <Link href="/calendar" className="mb-2 inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink">
          <Icon name="back" size={12} /> Content calendar
        </Link>
        <h1 className="text-[30px] font-medium leading-tight tracking-[-0.02em] md:text-[36px]">Google Sheet</h1>
        <p className="mt-1 max-w-xl text-sm text-muted">One sheet for all brands. Nothing written in it reaches the calendar until you lock it here.</p>
      </header>
      <div className="rise mt-5 max-w-3xl [animation-delay:80ms]">
        <SheetLock link={state?.link || ""} last={state?.at ? { at: state.at, by: state.by, added: state.added, changed: state.changed, removed: state.removed } : null} />
      </div>
    </div>
  );
}
