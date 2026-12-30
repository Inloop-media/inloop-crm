import Link from "next/link";
import ActivityRefresh from "@/components/ActivityRefresh";
import { ActivityTabs, ActivityTop, Before053 } from "@/components/ActivityCards";
import { Avatar } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { listMembers } from "@/lib/leads";
import { liveNow } from "@/lib/activity";
import { statusOf } from "@/lib/activityRules";

export const metadata = { title: "Live · Work activity" };
export const dynamic = "force-dynamic";

// Admin: what each person in the trial is doing this minute. Just now, no history: the day itself is one click away.

const TONE = { work: "#34d399", idle: "#fbbf24", break: "#818cf8", off: "#8b8b94" };
const clock = (ms) => new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function ActivityLivePage() {
  await requireMember(isAdmin);
  const [{ people, missing }, members] = await Promise.all([liveNow(), listMembers({ activeOnly: true })]);
  const now = new Date().getTime();
  const order = ["work", "idle", "break", "off"];
  const list = members
    .filter((m) => people.has(m.id))
    .map((m) => ({ id: m.id, name: m.name, team: m.groups.map((g) => g.name).join(", ") || "No team", ...statusOf(people.get(m.id), now) }))
    .sort((a, b) => order.indexOf(a.tone) - order.indexOf(b.tone) || a.name.localeCompare(b.name));
  return (
    <div className="page">
      <ActivityRefresh at={new Date(now).toISOString()} every={60} />
      <ActivityTop eyebrow="Work activity" title="Live" sub={`What everyone in the trial is doing now. Looks again every minute, last at ${clock(now)}.`} right={<ActivityTabs on="/activity/live" />} />
      {missing ? (
        <Before053 />
      ) : (
        <section className="card max-w-4xl px-6 py-3">
          {list.length ? (
            <ul>
              {list.map((p) => (
                <li key={p.id} className="border-t border-line first:border-t-0">
                  <Link href={`/activity?person=${p.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
                    <Avatar name={p.name} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium">{p.name}</span>
                      <span className="block truncate text-[12px] text-muted">{p.team}</span>
                    </span>
                    <span className="flex w-full items-center gap-2.5 pl-[52px] text-[14px] sm:w-auto sm:pl-0 sm:text-right">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE[p.tone] }} />
                      <span>
                        {p.text}
                        {p.since && <span className="ml-2 text-[12px] text-muted">since {clock(p.since)}</span>}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-4 text-[14px] text-muted">Nobody is in the trial yet.</p>
          )}
        </section>
      )}
    </div>
  );
}
