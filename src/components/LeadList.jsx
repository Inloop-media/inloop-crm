import Link from "next/link";
import StatusBadge from "@/components/StatusBadge";
import { Avatar, BrandMark, Empty } from "@/components/ui";
import { fullName } from "@/lib/format";

const IST = "Asia/Kolkata";
const ago = (d, now) => {
  const m = Math.round((now - new Date(d).getTime()) / 60000);
  if (m < 60) return `${Math.max(1, m)}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  const days = Math.round(m / 1440);
  return days < 30 ? `${days}d ago` : new Date(d).toLocaleDateString("en-IN", { timeZone: IST, day: "numeric", month: "short" });
};
const TOUCH_LABEL = { status: "Status changed", remarks: "Note", meeting: "Meeting booked", email_sent: "Email sent", contact_added: "Contact added", brief: "Brief updated", details: "Details updated", info: "Info updated", assigned: "Assigned" };
const followText = (d, now) => {
  const t = new Date(d);
  const day = t.toLocaleDateString("en-CA", { timeZone: IST });
  const today = new Date(now).toLocaleDateString("en-CA", { timeZone: IST });
  const tomorrow = new Date(now + 864e5).toLocaleDateString("en-CA", { timeZone: IST });
  const time = t.toLocaleTimeString("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit" });
  if (day === today) return `Today, ${time}`;
  if (day === tomorrow) return `Tomorrow, ${time}`;
  return t.toLocaleDateString("en-IN", { timeZone: IST, day: "numeric", month: "short" }) + `, ${time}`;
};

/** Every lead in one table: who, how to reach them, where it stands, who has it, last touch, next follow-up. */
export default function LeadList({ leads, owners, touches = {}, now }) {
  if (!leads.length)
    return (
      <div className="card">
        <Empty icon="search">No leads match these filters.</Empty>
      </div>
    );
  const th = "border-b border-line px-4 py-2.5 font-semibold";
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[980px] border-separate border-spacing-0 text-left text-[13px]">
        <thead className="bg-panel-2/70 text-[10.5px] uppercase tracking-[0.08em] text-muted">
          <tr>
            <th className={`${th} pl-5`}>Lead</th>
            <th className={th}>Contact</th>
            <th className={th}>Status</th>
            <th className={th}>Owner</th>
            <th className={th}>Last interaction</th>
            <th className={th}>Next follow-up</th>
          </tr>
        </thead>
        <tbody>
          {leads.map((l) => {
            const touch = touches[l.id];
            const closed = ["Won", "Lost", "No Response"].includes(l.status);
            const due = l.follow_up_at && new Date(l.follow_up_at).getTime() < now;
            return (
              <tr key={l.id} className="group relative transition hover:bg-panel-2/60 [&>td]:border-b [&>td]:border-line [&:last-child>td]:border-0">
                <td className="py-2.5 pl-5 pr-3">
                  <Link href={`/leads/${l.id}`} className="flex items-center gap-3 after:absolute after:inset-0">
                    <BrandMark name={l.brand || fullName(l)} size={32} />
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="max-w-[220px] truncate font-medium group-hover:text-brand">{l.brand || fullName(l)}</span>
                        <span className="code">{l.code}</span>
                      </span>
                      <span className="block max-w-[260px] truncate text-[11.5px] text-muted">{[l.brand ? fullName(l) : "", l.service].filter(Boolean).join(" · ") || "—"}</span>
                    </span>
                  </Link>
                </td>
                <td className="relative z-10 px-3 py-2.5 text-[12px]">
                  {l.phone ? (
                    <a href={`tel:${l.phone.replace(/[^\d+]/g, "")}`} className="block whitespace-nowrap hover:text-brand">
                      {l.phone}
                    </a>
                  ) : null}
                  {l.email ? (
                    <a href={`/leads/${l.id}#email`} className="block max-w-[200px] truncate text-muted hover:text-brand">
                      {l.email}
                    </a>
                  ) : null}
                  {!l.phone && !l.email && <span className="text-faint">—</span>}
                </td>
                <td className="px-3 py-2.5">
                  <StatusBadge status={l.status} />
                </td>
                <td className="px-3 py-2.5 text-[12px]">
                  {l.assigned_to ? (
                    <span className="inline-flex items-center gap-2 whitespace-nowrap">
                      <Avatar name={owners[l.assigned_to] || "?"} size={22} />
                      {(owners[l.assigned_to] || "—").split(" ")[0]}
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-300">Unassigned</span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-[12px]">
                  {touch ? (
                    <>
                      <span className="block whitespace-nowrap">{ago(touch.at, now)}</span>
                      <span className="block max-w-[170px] truncate text-[11px] text-muted">
                        {TOUCH_LABEL[touch.type] || "Updated"}
                        {touch.by ? ` · ${touch.by.split(" ")[0]}` : ""}
                      </span>
                    </>
                  ) : (
                    <span className="text-[11.5px] text-rose-500">No contact yet</span>
                  )}
                </td>
                <td className="px-3 py-2.5 pr-5 text-[12px]">
                  {closed ? (
                    <span className="text-faint">—</span>
                  ) : l.follow_up_at ? (
                    <>
                      <span className={`block whitespace-nowrap ${due ? "font-medium text-rose-500" : ""}`}>
                        {due ? "Overdue · " : ""}
                        {followText(l.follow_up_at, now)}
                      </span>
                      {l.follow_up_note && <span className="block max-w-[180px] truncate text-[11px] text-muted">{l.follow_up_note}</span>}
                    </>
                  ) : (
                    <span className="text-[11.5px] text-amber-600 dark:text-amber-400">Not set</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
