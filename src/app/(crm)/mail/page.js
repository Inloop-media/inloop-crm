import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { FilterPills, PageTop } from "@/components/Desk";
import Icon from "@/components/Icon";
import ConnectGmail from "@/components/ConnectGmail";
import { Compose, ThreadView } from "@/components/MailApp";
import { MAIL_BOXES, listMail, openMail } from "@/lib/gmail";
import { CalendarError } from "@/lib/google";
import { canSeeLead } from "@/lib/permissions";
import { db } from "@/lib/supabase/server";

export const metadata = { title: "Mail" };

const short = (d) => {
  const t = new Date(d);
  const today = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) === t.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
  return t.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...(today ? { hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "short" }) });
};

/** Your own Gmail inside the CRM: folders, search, read, reply, write. Only you see your mail. */
export default async function MailPage({ searchParams }) {
  const me = await requireMember();
  const sp = await searchParams;
  const box = MAIL_BOXES.some((b) => b.id === sp.box) ? sp.box : "inbox";
  const q = String(sp.q || "").slice(0, 200);
  const open = String(sp.t || "");
  const link = (o = {}) => {
    const p = new URLSearchParams({ ...(box !== "inbox" && { box }), ...(q && { q }), ...(sp.page && { page: sp.page }), ...o });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    return `/mail${p.size ? `?${p}` : ""}`;
  };
  const from = me.gmail_address || me.email;

  if (!me.gmail_connected_at)
    return (
      <div className="page max-w-3xl">
        <PageTop title="Mail" sub="Your Gmail, inside the CRM" />
        <div className="card flex flex-col items-start gap-3 p-6">
          <p className="text-sm text-muted">Connect your Gmail once to read, reply and write emails from here. Only you see your mail.</p>
          <ConnectGmail />
        </div>
      </div>
    );

  let data = null;
  let thread = null;
  let problem = null;
  try {
    [data, thread] = await Promise.all([listMail(me.id, { box, search: q, pageToken: sp.page || "" }), open ? openMail(me.id, open, from) : null]);
  } catch (e) {
    problem = e instanceof CalendarError ? e : new CalendarError("Couldn't load your mail — try again.");
  }

  // People in your mail who are also leads: a tag that opens the lead
  const emails = [...new Set([...(data?.threads || []).map((t) => t.email), ...(thread || []).map((m) => m.email)].filter((e) => /@/.test(e)))];
  const { data: leadRows } = emails.length ? await db().from("leads").select("id, email, assigned_to, brand, first_name").in("email", emails) : { data: [] };
  const leadOf = new Map((leadRows || []).filter((l) => canSeeLead(me, l)).map((l) => [String(l.email).toLowerCase(), l]));
  const threadLead = thread ? thread.map((m) => leadOf.get(m.email)).find(Boolean) : null;

  return (
    <div className="page max-w-[1400px]">
      <PageTop
        title="Mail"
        sub={`Your Gmail · ${from}`}
        right={
          <span className="flex items-center gap-3">
            <ConnectGmail className="text-xs text-muted underline hover:text-ink">Reconnect</ConnectGmail>
            <Compose from={from} />
          </span>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <FilterPills items={MAIL_BOXES.map((b) => ({ label: b.label, href: `/mail${b.id === "inbox" ? "" : `?box=${b.id}`}`, on: b.id === box }))} />
        <form action="/mail" className="ml-auto flex w-full items-center gap-2 sm:w-80">
          {box !== "inbox" && <input type="hidden" name="box" value={box} />}
          <input name="q" defaultValue={q} placeholder="Search mail" className="field" />
          <button className="btn-ghost btn-sm" aria-label="Search">
            <Icon name="search" size={14} />
          </button>
        </form>
      </div>

      {problem ? (
        <div className="card flex flex-col items-start gap-3 p-6">
          <p className="text-sm">{problem.message}</p>
          {problem.reconnect && <ConnectGmail>Connect Gmail again</ConnectGmail>}
        </div>
      ) : (
        <div className={`grid gap-5 ${open ? "lg:grid-cols-[minmax(320px,420px)_1fr]" : ""}`}>
          <div className={`card overflow-hidden ${open ? "hidden lg:block" : ""}`}>
            {!data.threads.length && <p className="p-6 text-sm text-muted">{q ? "Nothing matches that search." : "Nothing here."}</p>}
            <ul className="divide-y divide-line">
              {data.threads.map((t) => {
                const lead = leadOf.get(t.email);
                return (
                  <li key={t.id}>
                    <Link href={link({ t: t.id })} scroll={false} className={`flex gap-3 px-4 py-3 transition hover:bg-panel-2 ${open === t.id ? "bg-panel-2" : ""}`}>
                      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${t.unread ? "bg-brand" : "bg-transparent"}`} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span className={`truncate text-[13.5px] ${t.unread ? "font-semibold" : "font-medium text-ink/85"}`}>{t.who}</span>
                          {t.count > 1 && <span className="shrink-0 text-[11px] text-muted">{t.count}</span>}
                          {lead && <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">Lead</span>}
                          <span className="ml-auto shrink-0 text-[11.5px] text-muted">{short(t.at)}</span>
                        </span>
                        <span className={`block truncate text-[13px] ${t.unread ? "font-medium" : "text-ink/80"}`}>
                          {t.starred && "★ "}
                          {t.subject}
                        </span>
                        <span className="block truncate text-[12px] text-muted">{t.snippet}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {(sp.page || data.next) && (
              <div className="flex justify-between border-t border-line px-4 py-2.5 text-xs">
                {sp.page ? (
                  <Link href={link({ page: "", t: "" })} className="text-muted hover:text-ink">
                    ← Newest
                  </Link>
                ) : (
                  <span />
                )}
                {data.next && (
                  <Link href={link({ page: data.next, t: "" })} className="text-muted hover:text-ink">
                    Older →
                  </Link>
                )}
              </div>
            )}
          </div>

          {open && thread && (
            <div className="min-w-0">
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <Link href={link({ t: "" })} scroll={false} className="btn-ghost btn-sm lg:hidden">
                  <Icon name="back" size={13} /> Back
                </Link>
                <h2 className="min-w-0 flex-1 text-[22px] font-light tracking-[-0.02em]">{thread[0]?.subject || "(no subject)"}</h2>
                {threadLead && (
                  <Link href={`/leads/${threadLead.id}`} className="btn-ghost btn-sm">
                    <Icon name="leads" size={13} /> Open lead · {threadLead.brand || threadLead.first_name}
                  </Link>
                )}
              </div>
              <ThreadView key={open} id={open} messages={thread} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
