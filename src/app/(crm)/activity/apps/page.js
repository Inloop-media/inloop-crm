import Link from "next/link";
import { RateRow } from "@/components/ActivityForms";
import { ActivityTabs, ActivityTop, Before053 } from "@/components/ActivityCards";
import { requireMember } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { listMembers } from "@/lib/leads";
import { activityDays, activityRules, trialPeople } from "@/lib/activity";
import { addDays, addUp, hm, istDay, rater } from "@/lib/activityRules";

export const metadata = { title: "Apps · Work activity" };
export const dynamic = "force-dynamic";

// Admin: what each app and website counts as, for everyone or for one team. Lists what people really used in the last 14 days.

export default async function ActivityAppsPage({ searchParams }) {
  await requireMember(isAdmin);
  const { team: asked } = await searchParams;
  const { people, missing } = await trialPeople();
  if (missing) return <div className="page"><ActivityTop eyebrow="Work activity" title="Apps" right={<ActivityTabs on="/activity/apps" />} /><Before053 /></div>;
  const members = (await listMembers()).filter((m) => people.some((p) => p.member_id === m.id));
  const teams = [...new Map(members.flatMap((m) => m.groups).filter((g) => g.kind !== "execution").map((g) => [g.id, g])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const team = teams.find((g) => g.id === asked);
  const ids = (team ? members.filter((m) => m.groups.some((g) => g.id === team.id)) : members).map((m) => m.id);
  const [rows, rules] = await Promise.all([activityDays(ids, addDays(istDay(), -13), istDay(), { items: true }), activityRules()]);
  const { items } = addUp(rows, rater(rules, team ? [team] : []));

  return (
    <div className="page">
      <ActivityTop eyebrow="Work activity" title="Apps" sub="Say what each app counts as. A new app starts as neutral. A change also applies to past days." right={<ActivityTabs on="/activity/apps" />} />
      <nav className="seg mb-5 max-w-full overflow-x-auto">
        <Link href="/activity/apps" data-on={!team} className="seg-item whitespace-nowrap">
          Everyone
        </Link>
        {teams.map((g) => (
          <Link key={g.id} href={`/activity/apps?team=${g.id}`} data-on={team?.id === g.id} className="seg-item whitespace-nowrap">
            {g.name}
          </Link>
        ))}
      </nav>
      <section className="card p-6">
        <p className="mb-4 text-[13px] text-muted">{team ? `Only for ${team.name}. This wins over the choice under Everyone.` : "For everyone, unless you choose something else for a team. Each team starts with its own tools marked productive: open a team to see them."}</p>
        {items.length ? (
          <ul>
            {items.map((it) => (
              <li key={`${it.kind}|${it.name}`} className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line py-3 first:border-t-0">
                <span className="min-w-0 flex-1 truncate text-[14px]">
                  {it.name}
                  <span className="ml-2 text-[12px] text-muted">{hm(it.s)}</span>
                </span>
                <RateRow kind={it.kind} name={it.name} team={team?.id || "all"} rating={it.rating} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[14px]">No apps yet. They appear here once a computer has sent its first day.</p>
        )}
      </section>
    </div>
  );
}
