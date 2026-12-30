import Link from "next/link";
import { AddApps, RateRow } from "@/components/ActivityForms";
import { ActivityTabs, ActivityTop, Before053, Block } from "@/components/ActivityCards";
import { requireMember } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { listMembers } from "@/lib/leads";
import { activityDays, activityRules, activityTeams, trialPeople } from "@/lib/activity";
import { addDays, addUp, hm, istDay, rater, RATINGS, startList } from "@/lib/activityRules";

export const metadata = { title: "Apps · Work activity" };
export const dynamic = "force-dynamic";

// Admin: which apps and websites count as productive, department by department. A list holds what the department starts
// with, what an admin added, and what its people really used in the last 14 days.

const NOTES = { 1: "Tools of the work.", 0: "Neither good nor bad. Anything new lands here until you decide.", "-1": "Not part of the work." };

export default async function ActivityAppsPage({ searchParams }) {
  await requireMember(isAdmin);
  const { team: asked } = await searchParams;
  const { people, missing } = await trialPeople();
  if (missing) return <div className="page"><ActivityTop eyebrow="Work activity" title="Apps" right={<ActivityTabs on="/activity/apps" />} /><Before053 /></div>;
  const [teams, everyone, rules] = await Promise.all([activityTeams(), listMembers(), activityRules()]);
  const members = everyone.filter((m) => people.some((p) => p.member_id === m.id));
  const team = teams.find((g) => g.id === asked);
  const teamId = team?.id || "all";
  const ids = (team ? members.filter((m) => m.groups.some((g) => g.id === team.id)) : members).map((m) => m.id);
  const rate = rater(rules, team ? [team] : []);
  const used = addUp(await activityDays(ids, addDays(istDay(), -13), istDay(), { items: true }), rate).items;

  // One line per name. Saved names are lower case, so a nicer spelling from the other two wins
  const list = new Map();
  const add = (it, more) => {
    const key = `${it.kind}|${it.name.toLowerCase()}`;
    list.set(key, { s: 0, ...it, ...list.get(key), ...more });
  };
  for (const it of used) add({ kind: it.kind, name: it.name }, { s: it.s, keep: true });
  for (const it of startList(team?.kind || "all")) add(it, { keep: true });
  for (const r of rules) if (r.team === teamId) add({ kind: r.kind, name: r.kind === "app" ? r.name[0].toUpperCase() + r.name.slice(1) : r.name });
  const items = [...list.values()].map((it) => ({ ...it, rating: rate(it.kind, it.name) })).sort((a, b) => b.s - a.s || a.name.localeCompare(b.name));

  return (
    <div className="page">
      <ActivityTop eyebrow="Work activity" title="Apps" sub="Choose what counts as productive in each department. A change also applies to past days." right={<ActivityTabs on="/activity/apps" />} />
      <nav className="seg mb-5 max-w-full overflow-x-auto" aria-label="Department">
        <Link href="/activity/apps" data-on={!team} className="seg-item whitespace-nowrap">
          Everyone
        </Link>
        {teams.map((g) => (
          <Link key={g.id} href={`/activity/apps?team=${g.id}`} data-on={team?.id === g.id} className="seg-item whitespace-nowrap">
            {g.name}
          </Link>
        ))}
      </nav>
      <div className="max-w-4xl space-y-5">
        <Block title="Add to the list" note={team ? `Only for ${team.name}. This wins over the choice under Everyone.` : "For all departments, unless a department has its own choice."}>
          <AddApps key={teamId} team={teamId} teamName={team?.name || "everyone"} />
        </Block>
        {RATINGS.map((r) => {
          const group = items.filter((it) => it.rating === r.value);
          return (
            <Block key={r.value} title={`${r.label} (${group.length})`} note={NOTES[r.value]}>
              {group.length ? (
                <ul>
                  {group.map((it) => (
                    <li key={`${it.kind}|${it.name}`} className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line py-3 first:border-t-0">
                      <span className="min-w-0 flex-1 truncate text-[14px]">
                        {it.name}
                        {it.s > 0 && <span className="ml-2 text-[12px] text-muted">{hm(it.s)}</span>}
                      </span>
                      <RateRow kind={it.kind} name={it.name} team={teamId} rating={it.rating} canRemove={!it.keep} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-muted">Nothing here yet.</p>
              )}
            </Block>
          );
        })}
      </div>
    </div>
  );
}
