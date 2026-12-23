// Tasks (layout "B"): a title with one row of views, a short filter row (team / brand / type as
// dropdowns, not long pill rows), three numbers, then one list per stage. Empty stages hide.
import Link from "next/link";
import { Avatar, Panel } from "@/components/ui";
import Icon from "@/components/Icon";
import { FilterPills, PageTop, Section } from "@/components/Desk";
import TaskBoard from "@/components/TaskBoard";
import TaskDesk from "@/components/TaskDesk";
import { filterHref, filterTasks } from "@/lib/taskFilters";
import QuickAssign from "@/components/QuickAssign";
import { listBrands } from "@/lib/brands";
import UpdateRequests from "@/components/UpdateRequests";
import TeamToCheck from "@/components/TeamToCheck";
import TeamTasks from "@/components/TeamTasks";
import { requireMember } from "@/lib/auth";
import { leadAllTasks, listMakers, listTasks } from "@/lib/tasks";
import { canAssignTasks, headsTeam, leadTeam, myTeam, reviewRights } from "@/lib/permissions";
import { OPEN_TASK } from "@/lib/constants";
import { listCampaigns } from "@/lib/campaigns";
import CampaignNew, { CampaignStatus } from "@/components/CampaignNew";

export const metadata = { title: "Tasks" };
// Kept in the browser for 5 minutes, reloaded quietly when something on it changed (src/lib/pageCache.js)
export const unstable_dynamicStaleTime = 300;
/** The brands in a list of tasks, for the brand filter. */
const brandsOf = (tasks) => [...new Map(tasks.filter((t) => t.brand).map((t) => [t.brand.id, { id: t.brand.id, name: t.brand.name }])).values()].sort((a, b) => a.name.localeCompare(b.name));
const nowMs = () => Date.now();

const overdue = (t) => OPEN_TASK.includes(t.status) && t.due_at && new Date(t.due_at).getTime() < nowMs();
const KIND_LABEL = {
  design: "Designer",
  development: "Developer",
  video: "Video editor",
  performance: "Performance",
  social: "Social media",
  production: "Production",
  execution: "Co-founders",
  strategy: "Creative strategist",
  sales: "Sales",
  head: "Manager",
};

const APPROVED = ["ready", "sent_to_client", "done"];
const toCheck = (t) => ["completed", "client_rejected"].includes(t.status);
/** How far a set of tasks has got: approved / all (on hold left out). */
const progress = (list) => {
  const counted = list.filter((t) => t.status !== "on_hold");
  return { total: counted.length, approved: counted.filter((t) => APPROVED.includes(t.status)).length };
};
function Bar({ p, className = "h-1.5" }) {
  return (
    <span className={`block overflow-hidden rounded-full bg-panel-2 ${className}`}>
      <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${p.total ? (p.approved / p.total) * 100 : 0}%` }} />
    </span>
  );
}

/** One card per brand: what's waiting, what's late, what's moving, how much is approved. Opens the brand's tasks. */
function BrandCards({ tasks, campaigns, link }) {
  const brands = [...new Map(tasks.filter((t) => t.brand).map((t) => [t.brand.id, t.brand.name])).entries()]
    .map(([id, name]) => {
      const mine = tasks.filter((t) => t.brand_id === id);
      const open = mine.filter((t) => OPEN_TASK.includes(t.status));
      return {
        id,
        name,
        check: mine.filter(toCheck).length,
        late: open.filter(overdue).length,
        open: open.length,
        hold: mine.filter((t) => t.status === "on_hold").length,
        p: progress(mine),
        campaigns: campaigns.filter((c) => c.brand_id === id && c.status === "active"),
      };
    })
    .sort((a, b) => b.late - a.late || b.check - a.check || b.open - a.open || a.name.localeCompare(b.name));
  if (!brands.length) return <Panel title="No tasks yet"><p className="text-sm text-muted">Give a task to a brand and it shows up here.</p></Panel>;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {brands.map((b) => (
        <Link key={b.id} href={link(b.id)} className="card card-hover flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="truncate text-[20px] font-medium tracking-[-0.02em]">{b.name}</h3>
              <p className="mt-0.5 truncate text-[12px] text-muted">{b.campaigns.length ? b.campaigns.map((c) => c.name).join(" · ") : "No campaign running"}</p>
            </div>
            <Icon name="arrow" size={15} className="mt-1.5 shrink-0 text-muted" />
          </div>
          <div className="grid grid-cols-4 gap-2 text-center">
            {[
              ["To check", b.check, "text-violet-500"],
              ["Late", b.late, "text-rose-500"],
              ["Working", b.open, "text-sky-500"],
              ["On hold", b.hold, "text-amber-500"],
            ].map(([label, n, tone]) => (
              <div key={label} className="rounded-xl bg-panel-2 px-1 py-2">
                <p className={`text-[22px] font-medium leading-none tabular-nums ${n ? tone : "text-faint"}`}>{n}</p>
                <p className="mt-1 text-[10.5px] text-muted">{label}</p>
              </div>
            ))}
          </div>
          <div>
            <Bar p={b.p} />
            <p className="mt-1.5 text-[11.5px] text-muted">
              {b.p.approved} of {b.p.total} approved
            </p>
          </div>
        </Link>
      ))}
    </div>
  );
}

/** A brand's campaigns above its tasks: each with how much of its work is approved; tap one to see only its tasks. */
function CampaignBar({ brand, campaigns, tasks, picked, href, canEdit }) {
  const mine = campaigns.filter((c) => c.brand_id === brand.id);
  const none = tasks.filter((t) => !t.campaign_id);
  const chip = (on) => `flex min-w-[170px] flex-col gap-2 rounded-2xl border px-4 py-3 text-left transition ${on ? "border-brand/50 bg-brand/[0.07]" : "border-line bg-panel hover:border-line-strong"}`;
  const pc = mine.find((c) => c.id === picked);
  return (
    <section className="rise mb-5">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Link href={href({ brand: "", campaign: "", view: "" })} className="btn-ghost btn-sm">
          <Icon name="back" size={13} /> All brands
        </Link>
        <h2 className="text-[26px] font-light tracking-[-0.03em]">{brand.name}</h2>
        <span className="ml-auto flex gap-2">
          {pc && canEdit && <CampaignStatus id={pc.id} done={pc.status === "done"} />}
          {canEdit && <CampaignNew brandId={brand.id} />}
        </span>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        <Link href={href({ campaign: "" })} className={chip(!picked)}>
          <span className="text-[13px] font-medium">All work</span>
          <Bar p={progress(tasks)} className="h-1" />
          <span className="text-[11px] text-muted">{progress(tasks).approved} / {progress(tasks).total} approved</span>
        </Link>
        {mine.map((c) => {
          const p = progress(tasks.filter((t) => t.campaign_id === c.id));
          return (
            <Link key={c.id} href={href({ campaign: c.id })} className={chip(picked === c.id)}>
              <span className="flex items-center gap-1.5 text-[13px] font-medium">
                <span className="truncate">{c.name}</span>
                {c.status === "done" && <span className="rounded-full bg-emerald-500/15 px-1.5 text-[10px] text-emerald-600 dark:text-emerald-400">done</span>}
              </span>
              <Bar p={p} className="h-1" />
              <span className="text-[11px] text-muted">
                {p.approved} / {p.total} approved{c.ends_on ? ` · ends ${new Date(`${c.ends_on}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}
              </span>
            </Link>
          );
        })}
        {mine.length > 0 && none.length > 0 && (
          <Link href={href({ campaign: "none" })} className={chip(picked === "none")}>
            <span className="text-[13px] font-medium">Not in a campaign</span>
            <Bar p={progress(none)} className="h-1" />
            <span className="text-[11px] text-muted">{progress(none).approved} / {progress(none).total} approved</span>
          </Link>
        )}
      </div>
    </section>
  );
}

/** Everyone you look after, one row each: what they have open, what's late, what got approved. */
function Workload({ people, tasks, link }) {
  const open = tasks.filter((t) => OPEN_TASK.includes(t.status));
  const rows = people
    .map((p) => {
      const mine = open.filter((t) => t.assignee_id === p.id);
      return {
        ...p,
        mine,
        late: mine.filter(overdue).length,
        done: tasks.filter((t) => t.assignee_id === p.id && t.status === "done").length,
      };
    })
    .sort((a, b) => b.late - a.late || b.mine.length - a.mine.length || a.name.localeCompare(b.name));
  const max = Math.max(1, ...rows.map((r) => r.mine.length));
  return (
    <Section title="Team" count={rows.length}>
      {rows.map((p) => (
        <li key={p.id} className="flex items-center gap-3 border-b border-line py-3 last:border-0">
          <Avatar name={p.name} size={34} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <Link href={link(p.id)} className="truncate text-[14px] font-medium hover:underline">
                {p.name}
              </Link>
              <span className="shrink-0 text-[12px] tabular-nums text-muted">
                {p.mine.length} open
                {p.late ? <span className="text-rose-500"> · {p.late} late</span> : ""} · {p.done} approved
              </span>
            </div>
            <div className="mt-0.5 truncate text-[12px] text-muted">
              {p.mine.length
                ? p.mine.slice(0, 3).map((t, i) => (
                    <span key={t.id}>
                      {i > 0 && " · "}
                      <Link href={`/tasks/${t.id}`} className="hover:text-ink">
                        {t.title}
                      </Link>
                    </span>
                  ))
                : p.kinds.map((k) => KIND_LABEL[k] || k).join(" · ") || "No open work"}
            </div>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-panel-2">
              <span className={`block h-full rounded-full ${p.late ? "bg-rose-500" : "bg-ink/70"}`} style={{ width: `${(p.mine.length / max) * 100}%` }} />
            </div>
          </div>
        </li>
      ))}
    </Section>
  );
}

export default async function TasksPage({ searchParams }) {
  const me = await requireMember();
  const head = canAssignTasks(me);
  // Team leads (e.g. Ananya) get the same page, over their team's work and their own
  const lead = !head && leadTeam(me).length > 0;
  const sp = await searchParams;
  const { view } = sp;
  // Everything this page needs, asked for at the same time
  const [mine, everything, makers, brands, campaigns] = await Promise.all([
    listTasks(me, { view: "mine" }),
    head ? listTasks(me, { view: "all" }) : lead ? leadAllTasks(me) : [],
    head || lead ? listMakers(me) : [],
    head || lead ? listBrands() : [],
    head || lead ? listCampaigns() : [],
  ]);
  const everyone = lead ? makers.filter((p) => [...leadTeam(me), me.id].includes(p.id)) : makers;

  if (!head && !lead) {
    return (
      <div className="page max-w-5xl">
        <PageTop title="My tasks" sub="Do now first. Press Start when you begin; when it's ready, open the task, upload the file and submit." />
        <div className="rise mb-5 flex flex-col gap-5">
          <UpdateRequests me={me} />
          <TeamToCheck me={me} />
          <TeamTasks me={me} />
        </div>
        <TaskDesk me={me} sp={sp} base="/tasks" all={mine} active={brandsOf(mine)} member />
      </div>
    );
  }

  // Heads of departments start on their own team's work; "Everyone" shows the whole agency
  const team = myTeam(me);
  const teamView = !lead && me.role !== "admin" && headsTeam(me) && team.length > 0;
  // The CBO shares everyone's approved work with the client, so it shows in their list too
  const rights = reviewRights(me);
  const shares = rights.share && me.role !== "admin";
  const whole = sp.who === "all" || !teamView;
  const allWork = whole ? everything : everything.filter((t) => team.includes(t.assignee_id) || t.assigned_by === me.id || (shares && ["ready", "sent_to_client"].includes(t.status)));
  // One brand open (from its card): its campaigns on top, and a campaign picked narrows the list to its tasks
  const brandTasks = sp.brand ? allWork.filter((t) => t.brand_id === sp.brand) : [];
  const openBrand = brandTasks[0]?.brand || brands.find((b) => b.id === sp.brand) || null;
  const campaignIds = campaigns.filter((c) => c.brand_id === openBrand?.id).map((c) => c.id);
  const campaign = sp.campaign === "none" || campaignIds.includes(sp.campaign) ? sp.campaign : "";
  const all = campaign ? allWork.filter((t) => (campaign === "none" ? !t.campaign_id : t.campaign_id === campaign)) : allWork;
  const people = whole ? everyone : everyone.filter((p) => team.includes(p.id) || p.id === me.id);
  const active = brands.filter((b) => b.stage === "active" || b.id === openBrand?.id).map((b) => ({ id: b.id, name: b.name }));
  const myOpen = mine.filter((t) => t.status !== "done").length;
  const views = [{ id: "brands", label: "Brands" }, { id: "list", label: "List" }, { id: "board", label: "Board" }, { id: "team", label: "Team" }, ...(mine.length ? [{ id: "mine", label: "Assigned to me", count: myOpen, alert: myOpen > 0 }] : [])];
  // Tasks given to a manager / CBO / team lead themselves: called out so they aren't missed
  const myTodo = mine.filter((t) => OPEN_TASK.includes(t.status));
  const myLate = myTodo.filter(overdue).length;
  // Start on the brand cards; a brand opened from its card shows its list
  const current = views.find((t) => t.id === view)?.id || (openBrand ? "list" : "brands");
  const keep = {
    ...(current !== "brands" && !(current === "list" && openBrand) && { view: current }),
    ...(sp.who === "all" && { who: "all" }),
    ...(campaign && { campaign }),
  };
  const f = filterTasks({ all, sp, me, active, lead, shares });
  const href = (o) => filterHref("/tasks", f, sp, keep, o);
  const showFilters = current === "list" || current === "board";

  return (
    <div className="page">
      <PageTop
        title="Tasks"
        sub={lead ? "Your team's work and yours" : teamView && !whole ? (me.ledGroups || []).map((g) => g.name).join(", ") : "Everyone's work"}
        right={
          <>
            <FilterPills
              items={views.map((v) => ({
                label: v.label,
                count: v.count,
                alert: v.alert,
                href: href({ view: v.id === "brands" ? "" : v.id, ...(v.id === "brands" && { brand: "", campaign: "" }) }),
                on: current === v.id,
              }))}
            />
            {head && <QuickAssign key={`${f.brand}-${campaign}`} brands={active} people={everyone} defaultBrand={f.brand} campaigns={campaigns} defaultCampaign={campaign === "none" ? "" : campaign} label="New task" />}
          </>
        }
      />

      {current !== "mine" && myTodo.length > 0 && (
        <Link
          href={href({ view: "mine" })}
          className="rise mb-4 flex items-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/[0.07] px-4 py-3 transition hover:bg-rose-500/[0.12]"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-rose-500 text-white">
            <Icon name="tasks" size={15} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-medium">
              {myTodo.length} task{myTodo.length > 1 ? "s are" : " is"} assigned to you
              {myLate > 0 && <span className="text-rose-500"> · {myLate} late</span>}
            </span>
            <span className="block truncate text-[12px] text-muted">{myTodo.slice(0, 3).map((t) => t.title).join(" · ")}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-[13px] font-medium text-rose-600 dark:text-rose-400">
            Open <Icon name="arrow" size={13} />
          </span>
        </Link>
      )}

      {current === "brands" && (
        <div className="rise">
          {teamView && (
            <div className="mb-5">
              <FilterPills
                items={[
                  { label: "My team", href: href({ who: "" }), on: !whole },
                  { label: "Everyone", href: href({ who: "all" }), on: whole },
                ]}
              />
            </div>
          )}
          <BrandCards tasks={allWork} campaigns={campaigns} link={(id) => `/tasks?${new URLSearchParams({ brand: id, ...(sp.who === "all" ? { who: "all" } : {}) })}`} />
        </div>
      )}

      {showFilters && openBrand && current === "list" && <CampaignBar brand={openBrand} campaigns={campaigns} tasks={brandTasks} picked={campaign} href={href} canEdit={head} />}

      {showFilters && (
        <TaskDesk
          me={me}
          sp={sp}
          base="/tasks"
          all={all}
          active={active}
          head={head}
          lead={lead}
          shares={shares}
          keep={keep}
          showList={current === "list"}
          extra={
            teamView && (
              <FilterPills
                items={[
                  { label: "My team", href: href({ who: "" }), on: !whole },
                  { label: "Everyone", href: href({ who: "all" }), on: whole },
                ]}
              />
            )
          }
        />
      )}
      {current === "team" && teamView && (
        <div className="rise mb-5">
          <FilterPills
            items={[
              { label: "My team", href: href({ who: "" }), on: !whole },
              { label: "Everyone", href: href({ who: "all" }), on: whole },
            ]}
          />
        </div>
      )}

      <div className="rise">
        {current === "board" && <TaskBoard tasks={f.shown} showBrand={!f.brand} rights={rights} />}
        {current === "team" &&
          (people.length ? (
            <Workload people={people} tasks={all} link={(id) => href({ view: "", person: id })} />
          ) : (
            <Panel title="No team yet">
              <p className="text-sm text-muted">Add people to the Designers, Developers and Video Editors groups on the Team page — they show up here and in the task picker.</p>
            </Panel>
          ))}
        {current === "mine" && <TaskDesk me={me} sp={sp} base="/tasks" all={mine} active={brandsOf(mine)} member keep={{ view: "mine" }} />}
      </div>
    </div>
  );
}
