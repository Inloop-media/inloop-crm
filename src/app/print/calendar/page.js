// A print-friendly content calendar for one brand's month — the browser saves it as a PDF.
//   /print/calendar?brand=<id>&month=2026-12
import { notFound } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { canSeeCalendar } from "@/lib/permissions";
import { calendarMonthExport } from "@/lib/calendarExport";
import PrintButton from "./PrintButton";

export const metadata = { title: "Content calendar — print" };

const COLS = [
  ["day", "Date", "w-[78px]"],
  ["type", "Type", "w-[70px]"],
  ["platform", "Platform", "w-[80px]"],
  ["title", "Content idea", ""],
  ["brief", "Brief & direction", ""],
  ["caption", "Caption", ""],
  ["status", "Status", "w-[90px]"],
];

export default async function PrintCalendar({ searchParams }) {
  await requireMember(canSeeCalendar);
  const { brand, month, auto } = await searchParams;
  const data = await calendarMonthExport(brand, month);
  if (!data) notFound();
  return (
    <div className="min-h-screen bg-white px-8 py-8 text-[11px] leading-snug text-neutral-900 print:p-0">
      <style>{`@page { size: A4 landscape; margin: 12mm; } @media print { .no-print { display: none !important; } tr { break-inside: avoid; } }`}</style>
      <header className="mb-5 flex items-end justify-between gap-6 border-b border-neutral-300 pb-3">
        <div>
          <div className="text-[10px] uppercase tracking-[0.14em] text-neutral-500">Content calendar</div>
          <h1 className="text-[22px] font-semibold">
            {data.brand.name} · {data.monthName}
          </h1>
          <div className="text-neutral-500">
            {data.rows.length} posts{data.review ? ` · ${data.review}` : ""}
          </div>
        </div>
        <PrintButton auto={auto === "1"} />
      </header>

      {data.keyDates.length > 0 && (
        <section className="mb-5">
          <h2 className="mb-1.5 text-[12px] font-semibold">Important dates</h2>
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {data.keyDates.map((d, i) => (
              <li key={i}>
                <b className="font-medium">{d.label}</b> — {d.title} <span className="text-neutral-500">({d.kind})</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.rows.length ? (
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-neutral-400 text-left text-[10px] uppercase tracking-wide text-neutral-500">
              {COLS.map(([k, h, w]) => (
                <th key={k} className={`px-1.5 py-1.5 font-medium ${w}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={i} className="border-b border-neutral-200 align-top">
                <td className="px-1.5 py-1.5 font-medium">{r.day}</td>
                <td className="px-1.5 py-1.5">{r.type}</td>
                <td className="px-1.5 py-1.5">{r.platform}</td>
                <td className="px-1.5 py-1.5 font-medium">{r.title}</td>
                <td className="whitespace-pre-wrap px-1.5 py-1.5">{[r.creative_brief, r.creative_direction, r.cta && `CTA: ${r.cta}`].filter(Boolean).join("\n\n")}</td>
                <td className="whitespace-pre-wrap px-1.5 py-1.5">{r.caption || r.caption_direction}</td>
                <td className="px-1.5 py-1.5">
                  {r.status}
                  {r.assignee && <div className="text-neutral-500">{r.assignee}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-neutral-500">Nothing planned for this month yet.</p>
      )}
    </div>
  );
}
