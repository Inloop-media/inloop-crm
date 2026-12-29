import UpdateRequests from "@/components/UpdateRequests";
import Link from "next/link";
import UserHome from "@/components/UserHome";
import HeadHome, { ReviewRow } from "@/components/HeadHome";
import AdminHome from "@/components/AdminHome";
import AdminOverview from "@/components/AdminOverview";
import BrandMonth from "@/components/BrandMonth";
import { Avatar } from "@/components/ui";
import { GROUP_KINDS } from "@/lib/constants";
import { db } from "@/lib/supabase/server";
import Icon from "@/components/Icon";
import { requireMember } from "@/lib/auth";
import { dashboardData, myFollowUps } from "@/lib/leads";
import { listBrands } from "@/lib/brands";
import { leadAllTasks, listMakers, listTasks, reviewFiles } from "@/lib/tasks";
import TaskDesk from "@/components/TaskDesk";
import QuickAssign from "@/components/QuickAssign";
import { Block, HomeHeader } from "@/components/Home";
import { canReviewTask, canSeeAllLeads, canSeeLeads, headsTeam, isExecHead, isOpsHead, isSalesHead, isStrategist, leadTeam, myTeam, reviewRights, salesTeam } from "@/lib/permissions";
import TeamToCheck from "@/components/TeamToCheck";
import TeamTasks from "@/components/TeamTasks";
import CalendarPicks from "@/components/CalendarPicks";
import { listGroups } from "@/lib/leads";
import { TITLES, headIdsOf, ownHeadIds, runsGroup, sortGroups, teamLeadIdsOf, titleOf } from "@/lib/groups";

/** Every group this person is in or runs (one person can be in several), with their role there. */
async function MyGroups({ me }) {
  const all = await listGroups();
  const mine = sortGroups(all.filter((g) => g.members.some((m) => m.id === me.id) || teamLeadIdsOf(g).includes(me.id) || runsGroup(g, me.id)));
  if (!mine.length) return null;
  return (
    <Block title="Your groups" count={mine.length}>
      <ul className="mt-1">
        {mine.map((g) => {
          const role = teamLeadIdsOf(g).includes(me.id) ? "Team lead" : runsGroup(g, me.id) ? (g.kind !== "execution" && ownHeadIds(g).includes(me.id) ? "Manager" : me.title || "Manager") : "Member";
          const people = g.members.filter((m) => m.active).length;
          return (
            <li key={g.id} className="border-b border-line last:border-0">
              <Link href={runsGroup(g, me.id) || me.role === "admin" ? `/groups/${g.id}` : "/groups"} className="group flex items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium group-hover:text-brand">{g.name}</span>
                  <span className="block text-[11px] text-muted">
                    {people} {people === 1 ? "person" : "people"}
                  </span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${role === "Member" ? "bg-panel-2 text-muted" : "bg-brand/10 text-brand"}`}>{role}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Block>
  );
}

/**
 * Every group this person is in (one person can be in several — e.g. Abhay in Creative Strategists and
 * Development): who manages it, the team lead(s), their own role there and who else is in it.
 * Groups they run already show under "Your teams", so those are left out here.
 */
async function GroupCards({ me }) {
  const all = await listGroups();
  const led = new Set((me.ledGroups || []).map((g) => g.id));
  const mine = sortGroups(all.filter((g) => !led.has(g.id) && (g.members.some((m) => m.id === me.id) || teamLeadIdsOf(g).includes(me.id))));
  if (!mine.length) return null;
  const ids = [...new Set(mine.flatMap((g) => [...headIdsOf(g), ...teamLeadIdsOf(g)]))];
  const { data } = ids.length ? await db().from("members").select("id, name").in("id", ids) : { data: [] };
  const name = Object.fromEntries([...(data || []), ...mine.flatMap((g) => g.members)].map((m) => [m.id, m.name]));
  const names = (list) =>
    list
      .map((id) => name[id])
      .filter(Boolean)
      .join(", ");
  return (
    <section className="rise">
      <h2 className="mb-2 text-[13px] font-medium text-muted">
        Your groups <span className="text-faint">· {mine.length}</span>
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {mine.map((g) => {
          const heads = headIdsOf(g);
          const tl = teamLeadIdsOf(g);
          const people = g.members.filter((m) => m.active);
          const role = tl.includes(me.id) ? "Team lead" : runsGroup(g, me.id) ? "Manager" : "Member";
          const body = (
            <>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-medium">{g.name}</div>
                  <div className="text-[11px] text-muted">{GROUP_KINDS.find((k) => k.id === g.kind)?.label || g.kind}</div>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${role === "Member" ? "bg-panel-2 text-muted" : "bg-brand/12 text-brand"}`}>{role}</span>
              </div>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px]">
                {g.kind !== "execution" && (
                  <>
                    <dt className="text-muted">{ownHeadIds(g).length ? (heads.length > 1 ? "Managers" : "Manager") : titleOf(all, g.owner_id) || "Manager"}</dt>
                    <dd className="truncate">{names(heads) || <span className="text-faint">Not set</span>}</dd>
                    <dt className="text-muted">{tl.length > 1 ? "Team leads" : "Team lead"}</dt>
                    <dd className="truncate">{names(tl) || <span className="text-faint">Not set</span>}</dd>
                  </>
                )}
              </dl>
              <div className="mt-3 flex items-center gap-2">
                <span className="flex -space-x-2">
                  {people.slice(0, 5).map((m) => (
                    <Avatar key={m.id} name={m.name} size={24} />
                  ))}
                </span>
                <span className="truncate text-[11px] text-muted">
                  {people.length} {people.length === 1 ? "person" : "people"}
                </span>
              </div>
            </>
          );
          return runsGroup(g, me.id) || me.role === "admin" ? (
            <Link key={g.id} href={`/groups/${g.id}`} className="card card-hover block p-4">
              {body}
            </Link>
          ) : (
            <Link key={g.id} href="/groups" className="card card-hover block p-4">
              {body}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

/** The private to-do list (admin and the CBOs only). */

/** The admin overview's top row (as it was before the calmer redesign): team meetings, then group cards. */
function AdminTop({ me }) {
  return (
    <div className="flex flex-col gap-4">
      <BrandMonth />
      <UpdateRequests me={me} />
      <CalendarPicks me={me} />
      <GroupCards me={me} />
    </div>
  );
}

/** The top of the right column on every dashboard: team meetings, then the groups you're in. */
function Side({ me, desk = false }) {
  return (
    <>
      <UpdateRequests me={me} />
      <CalendarPicks me={me} />
      {!desk && <TeamToCheck me={me} />}
      {!desk && <TeamTasks me={me} />}
      <MyGroups me={me} />
    </>
  );
}

export const metadata = { title: "Dashboard" };
// Kept in the browser for 5 minutes, reloaded quietly when something on it changed (src/lib/pageCache.js)
export const unstable_dynamicStaleTime = 300;

/** Co-founders (Udit — CBO, Krrish — COO) and managers: their teams' work — what to check, what's late, how each brand is doing. */
async function ExecDashboard({ me, sp }) {
  const [allTasks, allPeople, brands] = await Promise.all([listTasks(me, { view: "all" }), listMakers(me), listBrands()]);
  // A head who runs groups sees their teams' work (and anything they assigned themselves)
  const team = myTeam(me);
  const scoped = headsTeam(me) && team.length;
  // — and the CBO also what's approved and waiting to be shared, whoever's team made it
  const rights = reviewRights(me);
  const withCbo = (t) => rights.share && ["ready", "sent_to_client"].includes(t.status);
  const tasks = (scoped ? allTasks.filter((t) => team.includes(t.assignee_id) || t.assigned_by === me.id || withCbo(t)) : allTasks).map((t) => ({ ...t, can_review: canReviewTask(me, t) }));
  const people = allPeople; // already only the people this head may assign to
  const active = brands.filter((b) => b.stage === "active").map((b) => ({ id: b.id, name: b.name }));
  const theirBrands = scoped ? active.filter((b) => tasks.some((t) => t.brand?.id === b.id)) : active;
  const files = await reviewFiles(tasks, ["completed", "client_rejected", ...(rights.share ? ["ready"] : [])]);
  return (
    <div className="page">
      <HomeHeader
        name={me.name}
        sub={[TITLES[me.title], scoped && (me.ledGroups || []).filter((g) => g.kind !== "execution").map((g) => g.name).join(", ")].filter(Boolean).join(" · ")}
        actions={
          <>
            <Link href="/calendar" className="btn-ghost btn-sm">
              <Icon name="calendar" size={13} /> Content calendar
            </Link>
            <QuickAssign brands={active} people={people} label="New task" />
          </>
        }
      />
      {isOpsHead(me) && (
        <div className="mb-5">
          <BrandMonth />
        </div>
      )}
      <HeadHome
        tasks={tasks}
        brands={theirBrands}
        files={files}
        rights={rights}
        side={<Side me={me} />}
        desk={<TaskDesk me={me} sp={sp} base="/" all={tasks} active={active} head shares={rights.share} checkRow={(t) => <ReviewRow key={t.id} t={t} files={files[t.id] || []} rights={rights} />} />}
      />
    </div>
  );
}

/** Sales head (Arushi): the sales dashboard, about their own team's leads. */
async function SalesHeadDashboard({ me }) {
  const data = await dashboardData(me);
  const team = [me.id, ...salesTeam(me)];
  return <AdminHome me={me} data={{ ...data, members: data.members.filter((m) => team.includes(m.id)) }} brands={[]} tasks={[]} salesOnly side={<Side me={me} />} />;
}

export default async function Dashboard({ searchParams }) {
  const me = await requireMember();
  const sp = (await searchParams) || {};
  const staff = canSeeAllLeads(me);

  // Heads of departments see their own teams (the admin always sees everything)
  if (me.role !== "admin" && isSalesHead(me)) return <SalesHeadDashboard me={me} />;
  if (me.role !== "admin" && headsTeam(me)) return <ExecDashboard me={me} sp={sp} />;
  // Execution heads who aren't also on sales / strategy get a dashboard about their tasks
  if (isExecHead(me) && !staff && !canSeeLeads(me) && !isStrategist(me)) return <ExecDashboard me={me} sp={sp} />;

  // Admin / ops: what needs them, the agency at a glance, meetings
  if (staff) {
    const [data, tasks, brands, people] = await Promise.all([dashboardData(me), listTasks(me, { view: "all" }), listBrands(), listMakers(me)]);
    const active = brands.filter((b) => b.stage === "active").map((b) => ({ id: b.id, name: b.name }));
    return <AdminOverview me={me} data={data} brands={brands} tasks={tasks} actions={<QuickAssign brands={active} people={people} label="New task" />} meetings={<AdminTop me={me} />} />;
  }

  // Everyone else: the admin look, about their own work (tasks, leads and/or briefs — whatever they do)
  const lead = leadTeam(me).length > 0;
  const [data, tasks, followUps, teamTasks, brands] = await Promise.all([dashboardData(me), listTasks(me, { view: "mine" }), myFollowUps(me), lead ? leadAllTasks(me) : [], lead ? listBrands() : []]);
  const active = brands.filter((b) => b.stage === "active").map((b) => ({ id: b.id, name: b.name }));
  return (
    <UserHome
      me={me}
      data={data}
      tasks={tasks}
      followUps={followUps}
      side={<Side me={me} desk={lead} />}
      sub={(me.groups || []).map((g) => g.name).join(", ")}
      desk={
        lead ? (
          <TaskDesk me={me} sp={sp} base="/" all={teamTasks} active={active} lead />
        ) : tasks.length ? (
          <TaskDesk me={me} sp={sp} base="/" all={tasks} active={[...new Map(tasks.filter((t) => t.brand).map((t) => [t.brand.id, { id: t.brand.id, name: t.brand.name }])).values()]} member />
        ) : null
      }
    />
  );
}
