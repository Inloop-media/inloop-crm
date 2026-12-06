// Download one brand's content calendar for a month as a CSV (opens in Excel / Google Sheets).
//   /calendar/export?brand=<id>&month=2026-12
import { getCurrentMember } from "@/lib/auth";
import { canSeeCalendar } from "@/lib/permissions";
import { calendarMonthExport, toCsv } from "@/lib/calendarExport";

export async function GET(request) {
  const me = await getCurrentMember();
  if (!me || !canSeeCalendar(me)) return new Response("Not allowed", { status: 403 });
  const { searchParams } = new URL(request.url);
  const data = await calendarMonthExport(searchParams.get("brand"), searchParams.get("month"));
  if (!data) return new Response("Brand not found", { status: 404 });
  const file = `${data.brand.name} - ${data.monthName} - content calendar.csv`.replace(/[^\w .()-]+/g, "");
  return new Response(toCsv(data), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file}"; filename*=UTF-8''${encodeURIComponent(file)}`,
      "Cache-Control": "no-store",
    },
  });
}
