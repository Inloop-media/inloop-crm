import Link from "next/link";
import Icon from "@/components/Icon";
import ContentSheet from "@/components/ContentSheet";
import { requireMember } from "@/lib/auth";
import { listBrands } from "@/lib/brands";
import { db } from "@/lib/supabase/server";
import { loadItems, monthLabel, shiftMonth, validMonth } from "@/lib/calendar";
import { canDeleteCalendar, canEditCalendar, canSeeCalendar } from "@/lib/permissions";

export const metadata = { title: "Content sheet" };
// Kept in the browser for 5 minutes, reloaded quietly when something on it changed (src/lib/pageCache.js)
export const unstable_dynamicStaleTime = 300;

// The fields a row carries into the grid (a calendar post, or a free tab's row data)
const pick = (p) => ({
  publish_on: p.publish_on || "",
  kind: p.kind || "post",
  platform: p.platform || "",
  title: p.title || "",
  notes: p.notes || "",
  creative_brief: p.creative_brief || "",
  creative_direction: p.creative_direction || "",
  caption_direction: p.caption_direction || "",
  caption: p.caption || "",
  cta_objective: p.cta_objective || "",
  extra: Array.isArray(p.extra) ? p.extra : [],
});

export default async function SheetPage({ searchParams }) {
  const me = await requireMember(canSeeCalendar);
  const sp = await searchParams;
  const month = validMonth(sp.month);
  const brands = (await listBrands())
    .filter((b) => b.stage === "active")
    .map((b) => ({ id: b.id, name: b.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const { data: freeTabs, error: tabsError } = await db().from("sheet_tabs").select("id, name").order("position").order("created_at");
  const free = tabsError ? [] : freeTabs || [];

  // ?tab = all | <brand id> | t:<free tab id>
  const raw = String(sp.tab || "all");
  const brand = brands.find((b) => b.id === raw);
  const freeTab = raw.startsWith("t:") ? free.find((t) => `t:${t.id}` === raw) : null;
  const tab = brand ? { kind: "brand", id: brand.id, name: brand.name } : freeTab ? { kind: "free", id: freeTab.id, name: freeTab.name } : { kind: "all", id: "all", name: "All brands" };

  let rows = [];
  if (tab.kind === "free") {
    const { data } = await db().from("sheet_rows").select("id, data, position").eq("tab_id", tab.id).order("position").order("created_at");
    // a free tab shows this month's rows and the rows with no date yet
    rows = (data || []).map((r) => ({ id: r.id, ...pick(r.data || {}), locked: false })).filter((r) => !r.publish_on || r.publish_on.startsWith(month));
  } else {
    const items = await loadItems(tab.kind === "brand" ? [tab.id] : brands.map((b) => b.id), month);
    rows = items.map((p) => ({ id: p.id, brand_id: p.brand_id, ...pick(p), locked: Boolean(p.task_id) || p.status !== "planned" }));
  }

  const q = (p) => `/sheet?${new URLSearchParams({ tab: raw, ...p })}`;

  return (
    <div className="page !pb-0">
      <header className="rise flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <p className="text-sm text-muted">Content calendar as a sheet — edit a cell and the calendar changes with it</p>
          <h1 className="text-[30px] font-medium leading-tight tracking-[-0.02em] md:text-[36px]">Content sheet</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/calendar?month=${month}${brand ? `&brand=${brand.id}` : ""}`} className="btn-ghost btn-sm">
            <Icon name="calendar" size={13} /> Calendar
          </Link>
          <div className="flex items-center gap-1">
            <Link href={q({ month: shiftMonth(month, -1) })} className="icon-btn !h-9 !w-9" aria-label="Previous month">
              <Icon name="chevron" size={14} className="rotate-90" />
            </Link>
            <span className="min-w-[9.5rem] text-center text-sm font-medium">{monthLabel(month)}</span>
            <Link href={q({ month: shiftMonth(month, 1) })} className="icon-btn !h-9 !w-9" aria-label="Next month">
              <Icon name="chevron" size={14} className="-rotate-90" />
            </Link>
          </div>
        </div>
      </header>

      <ContentSheet
        key={`${raw}-${month}`}
        month={month}
        monthName={monthLabel(month)}
        tab={tab}
        tabKey={raw}
        brands={brands}
        freeTabs={free}
        tabsReady={!tabsError}
        rows={rows}
        canEdit={canEditCalendar(me)}
        canDelete={canDeleteCalendar(me)}
      />
    </div>
  );
}
