// Cover for someone (admin): what's waiting on a person who's on leave or unavailable — move it, or do it yourself.
import Link from "next/link";
import CoverMove from "@/components/CoverMove";
import Icon from "@/components/Icon";
import { PageTop } from "@/components/Desk";
import { Avatar, Panel } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { coverPeople } from "@/lib/cover";
import { strategyPeople } from "@/lib/calendarPick";
import { listAssignees } from "@/lib/leads";
import { listMakers } from "@/lib/tasks";
import { isAdmin } from "@/lib/permissions";
import { TASK_STATUSES, taskKindLabel } from "@/lib/constants";
import { ago, fmtDateTime } from "@/lib/format";

export const metadata = { title: "Cover for someone" };

const nowMs = () => Date.now();
const first = (n) => String(n || "").split(" ")[0];
const PARTS = [
  ["tasks", "task"],
  ["checks", "to check"],
  ["requirements", "requirement"],
  ["leads", "lead"],
  ["briefs", "brief"],
];
const summary = (m) =>
  PARTS.filter(([k]) => m[k].length)
    .map(([k, w]) => `${m[k].length} ${w}${w !== "to check" && m[k].length > 1 ? "s" : ""}`)
    .join(" · ");

/** Things that aren't moved but done from their own page. */
function OpenList({ items }) {
  return (
    <ul>
      {items.map((i) => (
        <li key={i.id} className="border-b border-line last:border-0">
          <Link href={i.href} className="flex items-center gap-3 py-2.5 hover:text-brand">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">{i.title}</span>
              <span className="block truncate text-[12px] text-muted">{i.sub}</span>
            </span>
            <span className="btn-ghost btn-sm shrink-0">{i.label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default async function CoverPage({ searchParams }) {
  const me = await requireMember(isAdmin);
  const { who } = await searchParams;
  const people = await coverPeople();
  const person = people.find((p) => p.id === who && p.id !== me.id);

  if (!person) {
    const others = people.filter((p) => p.id !== me.id);
    return (
      <div className="page max-w-4xl">
        <PageTop title="Cover for someone" sub="Someone on leave or not available? Pick them to see what's waiting on them, then move it or do it yourself." />
        <ul className="rise card p-2">
          {others.map((p) => (
            <li key={p.id} className="border-b border-line last:border-0">
              <Link href={`/cover?who=${p.id}`} className="flex items-center gap-3 rounded-xl px-3 py-3 transition hover:bg-panel-2">
                <Avatar name={p.name} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-medium">
                    {p.name}
                    {!p.active && <span className="ml-2 rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] text-rose-400">Removed</span>}
                  </span>
                  <span className="block truncate text-[12px] text-muted">{summary(p) || "Nothing waiting"}</span>
                </span>
                {p.total > 0 && <span className="rounded-full bg-panel-3 px-2.5 py-0.5 text-[12px] font-medium tabular-nums">{p.total}</span>}
                <Icon name="chevron" size={13} className="-rotate-90 text-faint" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const [makers, sales, strategy] = await Promise.all([
    person.tasks.length ? listMakers(me) : [],
    person.leads.length ? listAssignees() : [],
    person.briefs.length ? strategyPeople() : { members: [] },
  ]);
  const notThem = (list) => list.filter((p) => p.id !== person.id).sort((a, b) => a.name.localeCompare(b.name));
  const now = nowMs();
  const name = first(person.name);

  return (
    <div className="page max-w-4xl">
      <Link href="/cover" className="mb-3 inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink">
        <Icon name="back" size={12} /> Everyone
      </Link>
      <PageTop title={`Cover for ${person.name}`} sub={summary(person) || "Nothing is waiting on them."} />
      <div className="rise flex flex-col gap-5">
        {person.tasks.length > 0 && (
          <Panel title={`Their tasks · ${person.tasks.length}`} sub="Give them to someone else. The same manager checks the work. Or open one and do it yourself.">
            <CoverMove
              kind="tasks"
              word="task"
              fromId={person.id}
              people={notThem(makers).map((p) => ({ id: p.id, name: p.name, hint: `${p.open || 0} open` }))}
              items={person.tasks.map((t) => {
                const late = t.due_at && t.status !== "on_hold" && new Date(t.due_at).getTime() < now;
                return { id: t.id, title: t.title, href: `/tasks/${t.id}`, late, sub: [t.brand?.name, taskKindLabel(t.kind), TASK_STATUSES[t.status]?.label, t.due_at && `${late ? "was due" : "due"} ${fmtDateTime(t.due_at)}`].filter(Boolean).join(" · ") };
              })}
            />
          </Panel>
        )}
        {person.checks.length > 0 && (
          <Panel title={`Waiting for ${name} to check · ${person.checks.length}`} sub="Open it and approve or send it back for them.">
            <OpenList items={person.checks.map((t) => ({ id: t.id, title: t.title, href: `/tasks/${t.id}`, label: "Open & check", sub: [t.assignee?.name, t.brand?.name, t.completed_at && `submitted ${ago(t.completed_at)}`].filter(Boolean).join(" · ") }))} />
          </Panel>
        )}
        {person.requirements.length > 0 && (
          <Panel title={`Requirements sent to ${name} · ${person.requirements.length}`} sub="Open one to finish it, approve it or pass it to anyone.">
            <OpenList items={person.requirements.map((r) => ({ id: r.id, title: r.title, href: `/requirements?box=all&open=${r.id}`, label: r.to_check ? "Open & approve" : "Open", sub: `From ${r.from?.name || "—"} · ${ago(r.created_at)}` }))} />
          </Panel>
        )}
        {person.leads.length > 0 && (
          <Panel title={`Their leads · ${person.leads.length}`} sub="Give them to someone else in sales.">
            <CoverMove kind="leads" word="lead" fromId={person.id} people={notThem(sales).map((p) => ({ id: p.id, name: p.name }))} items={person.leads.map((l) => ({ id: l.id, title: l.title, href: `/leads/${l.id}`, sub: `${l.code} · ${l.status}` }))} />
          </Panel>
        )}
        {person.briefs.length > 0 && (
          <Panel title={`Briefs they picked up · ${person.briefs.length}`} sub="Give them to another strategist, or open one and upload the documents yourself.">
            <CoverMove kind="briefs" word="brief" fromId={person.id} people={notThem(strategy.members).map((p) => ({ id: p.id, name: p.name }))} items={person.briefs.map((p) => ({ id: p.lead_id, title: p.title, href: `/leads/${p.lead_id}#proposal`, sub: p.lead?.code || "" }))} />
          </Panel>
        )}
      </div>
    </div>
  );
}
