import Link from "next/link";
import { Suspense } from "react";
import Board from "@/components/Board";
import Icon from "@/components/Icon";
import LeadList from "@/components/LeadList";
import LeadsToolbar from "@/components/LeadsToolbar";
import { FilterPills, PageTop } from "@/components/Desk";
import { Avatar } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { listLeads, listMembers } from "@/lib/leads";
import { FOLLOW_BUCKETS, PERIODS, STAGE_GROUPS, followBucket, lastTouches, scoreboard } from "@/lib/leadInsights";
import { CLOSED_STATUSES, STATUS_NAMES } from "@/lib/constants";
import { canAddLead, canImportLeads, canSeeAllLeads, canSeeLeads, isSalesHead, salesTeam, statusOptions } from "@/lib/permissions";

export const metadata = { title: "Leads" };
// Kept in the browser for 5 minutes, reloaded quietly when something on it changed (src/lib/pageCache.js)
export const unstable_dynamicStaleTime = 300;
const nowMs = () => Date.now();

/** One small chip with a count — the compact stage / follow-up filters. */
function Chip({ href, label, n, on, tone = "" }) {
  return (
    <Link
      href={href}
      scroll={false}
      className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium transition ${on ? "border-transparent bg-solid text-on-solid" : `border-line bg-panel hover:border-line-strong ${tone}`}`}
    >
      {label}
      <span className={`tabular-nums ${on ? "opacity-70" : "text-muted"}`}>{n}</span>
    </Link>
  );
}

export default async function LeadsPage({ searchParams }) {
  const me = await requireMember(canSeeLeads);
  const sp = await searchParams;
  const { q, owner, service } = sp;
  const view = ["board", "team"].includes(sp.view) ? sp.view : "list";
  const stage = STAGE_GROUPS.some((g) => g.id === sp.stage) ? sp.stage : "";
  const status = STATUS_NAMES.includes(sp.status) ? sp.status : "";
  const follow = FOLLOW_BUCKETS.some((b) => b.id === sp.follow) ? sp.follow : "";
  const period = PERIODS.some((p) => p.id === sp.period) ? sp.period : "month";
  const all = canSeeAllLeads(me);
  const head = isSalesHead(me);

  const [found, members] = await Promise.all([listLeads(me, view === "team" ? {} : { q, owner, service }), listMembers()]);
  const owners = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const now = nowMs();

  // Where leads come from, with how many (after search / owner / service). Website is always in the list, even at 0
  const bySource = found.reduce((n, l) => ({ ...n, [l.source || "manual"]: (n[l.source || "manual"] || 0) + 1 }), { website: 0 });
  const sources = Object.entries(bySource).sort((a, b) => (b[0] === "website") - (a[0] === "website") || b[1] - a[1]);
  const source = view !== "team" && Object.hasOwn(bySource, sp.source || "") ? sp.source : "";
  const base = source ? found.filter((l) => (l.source || "manual") === source) : found;

  // Links keep the other filters; o overrides
  const href = (o = {}) => {
    const p = new URLSearchParams({ ...(view !== "list" && { view }), ...(q && { q }), ...(owner && { owner }), ...(service && { service }), ...(source && { source }), ...(stage && { stage }), ...(status && { status }), ...(follow && { follow }), ...(view === "team" && period !== "month" && { period }), ...o });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    return `/leads${p.size ? `?${p}` : ""}`;
  };

  // Counts for the chips come from the search / owner / service / source filters only
  const stageOf = (l) => STAGE_GROUPS.find((g) => g.statuses.includes(l.status))?.id;
  const buckets = Object.fromEntries(FOLLOW_BUCKETS.map((b) => [b.id, base.filter((l) => followBucket(l, now) === b.id).length]));
  const leads = base.filter((l) => (!stage || stageOf(l) === stage) && (!status || l.status === status) && (!follow || followBucket(l, now) === follow));
  // Follow-ups: soonest first; otherwise newest first
  if (follow) leads.sort((a, b) => new Date(a.follow_up_at || 8.64e15) - new Date(b.follow_up_at || 8.64e15));

  const open = base.filter((l) => !CLOSED_STATUSES.includes(l.status));
  const unassigned = open.filter((l) => !l.assigned_to);
  const touches = view === "list" ? await lastTouches(leads.map((l) => l.id)) : {};

  // Team numbers: everyone in sales you can see (an executive sees their own)
  const salesPeople = members.filter((m) => m.active && m.groups.some((g) => g.kind === "sales"));
  const scope = all ? salesPeople : head ? members.filter((m) => [me.id, ...salesTeam(me)].includes(m.id)) : members.filter((m) => m.id === me.id);
  const board = view === "team" ? await scoreboard(scope.map((m) => ({ id: m.id, name: m.name })), base, period) : [];
  const total = (k) => board.reduce((n, r) => n + r[k], 0);

  return (
    <div className="page">
      <PageTop
        title={all ? "Leads" : head ? "Team leads" : "My leads"}
        sub={`${open.length} open${buckets.late ? ` · ${buckets.late} follow-up${buckets.late > 1 ? "s" : ""} overdue` : ""}${all || head ? ` · ${unassigned.length} unassigned` : ""}`}
        right={
          <>
            <FilterPills
              items={[
                { label: "List", href: href({ view: "", period: "" }), on: view === "list" },
                { label: "Board", href: href({ view: "board", period: "" }), on: view === "board" },
                { label: all || head ? "Team" : "My numbers", href: href({ view: "team" }), on: view === "team" },
              ]}
            />
            {canImportLeads(me) && (
              <Link href="/leads/import" className="btn-ghost btn-sm">
                <Icon name="upload" size={13} /> Upload sheet
              </Link>
            )}
            {canAddLead(me) && (
              <Link href="/leads/new" className="btn-primary btn-sm">
                <Icon name="plus" size={13} /> New lead
              </Link>
            )}
          </>
        }
      />

      {view !== "team" && (
        <>
          <div className="rise mb-3 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Stage</span>
            <Chip href={href({ stage: "", status: "" })} label="All" n={base.length} on={!stage && !status} />
            {STAGE_GROUPS.map((g) => (
              <Chip key={g.id} href={href({ stage: stage === g.id ? "" : g.id, status: "" })} label={g.label} n={base.filter((l) => g.statuses.includes(l.status)).length} on={stage === g.id} />
            ))}
          </div>
          <div className="rise mb-4 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Follow-up</span>
            {FOLLOW_BUCKETS.map((b) => (
              <Chip key={b.id} href={href({ follow: follow === b.id ? "" : b.id })} label={b.label} n={buckets[b.id]} on={follow === b.id} tone={b.id === "late" && buckets.late ? "text-rose-500" : b.id === "today" && buckets.today ? "text-amber-600 dark:text-amber-400" : ""} />
            ))}
          </div>
          <div className="rise mb-4">
            <Suspense>
              <LeadsToolbar members={members.filter((m) => m.active && m.groups.some((g) => g.kind === "sales") && (all || salesTeam(me).includes(m.id)))} showOwner={all || head} statuses={STATUS_NAMES} showStatus={view === "list"} sources={sources} total={found.length} />
            </Suspense>
          </div>
          {view === "list" ? <LeadList leads={leads} owners={owners} touches={touches} now={now} /> : <Board leads={leads} owners={owners} allowed={statusOptions(me)} />}
        </>
      )}

      {view === "team" && (
        <section className="rise">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <FilterPills items={PERIODS.map((p) => ({ label: p.label, href: href({ period: p.id === "month" ? "" : p.id }), on: period === p.id }))} />
            <p className="text-[12px] text-muted">Generated = leads they added · Allocated = leads given to them · Followed up = leads they worked on · Converted = Won · Closed = Lost / no response</p>
          </div>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[760px] border-separate border-spacing-0 text-left text-[13px]">
              <thead className="bg-panel-2/70 text-[10.5px] uppercase tracking-[0.08em] text-muted">
                <tr>
                  {["Person", "Generated", "Allocated", "Followed up", "Converted", "Closed", "Open now", "Overdue"].map((h, i) => (
                    <th key={h} className={`border-b border-line px-4 py-2.5 font-semibold ${i ? "text-right" : "pl-5"}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {board.map((r) => (
                  <tr key={r.id} className="hover:bg-panel-2/60 [&>td]:border-b [&>td]:border-line">
                    <td className="py-2.5 pl-5 pr-3">
                      <Link href={`/leads?owner=${r.id}`} className="inline-flex items-center gap-2.5 font-medium hover:text-brand">
                        <Avatar name={r.name} size={26} />
                        {r.name}
                      </Link>
                    </td>
                    {["generated", "allocated", "followed", "converted", "closed", "open"].map((k) => (
                      <td key={k} className={`px-4 py-2.5 text-right tabular-nums ${r[k] ? (k === "converted" ? "font-semibold text-emerald-600 dark:text-emerald-400" : "") : "text-faint"}`}>
                        {r[k]}
                      </td>
                    ))}
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {r.overdue ? (
                        <Link href={`/leads?owner=${r.id}&follow=late`} className="font-semibold text-rose-500 hover:underline">
                          {r.overdue}
                        </Link>
                      ) : (
                        <span className="text-faint">0</span>
                      )}
                    </td>
                  </tr>
                ))}
                {board.length > 1 && (
                  <tr className="bg-panel-2/50 font-semibold">
                    <td className="py-2.5 pl-5">Total</td>
                    {["generated", "allocated", "followed", "converted", "closed", "open", "overdue"].map((k) => (
                      <td key={k} className="px-4 py-2.5 text-right tabular-nums">
                        {total(k)}
                      </td>
                    ))}
                  </tr>
                )}
              </tbody>
            </table>
            {!board.length && <p className="p-6 text-sm text-muted">No one in sales yet.</p>}
          </div>
        </section>
      )}
    </div>
  );
}
