import { AddPerson, OfficeHours, RemovePerson } from "@/components/ActivityForms";
import { ActivityTabs, ActivityTop, Before053, Block } from "@/components/ActivityCards";
import { requireMember } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { listMembers } from "@/lib/leads";
import { officeHours, trialPeople } from "@/lib/activity";

export const metadata = { title: "People · Work activity" };
export const dynamic = "force-dynamic";

// Admin: who is in the trial, and the office hours. Each person agrees and connects their own computer.

const when = (iso) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function ActivityPeoplePage() {
  await requireMember(isAdmin);
  const [{ people, missing }, members, hours] = await Promise.all([trialPeople(), listMembers({ activeOnly: true }), officeHours()]);
  const byId = new Map(members.map((m) => [m.id, m]));
  const inTrial = people.filter((p) => byId.has(p.member_id)).map((p) => ({ ...p, ...byId.get(p.member_id) }));
  const ids = new Set(people.map((p) => p.member_id));
  return (
    <div className="page">
      <ActivityTop eyebrow="Work activity" title="People" sub="Add someone, then tell them to open Work activity in Loop. Nothing is tracked until they agree there." right={<ActivityTabs on="/activity/people" />} />
      {missing ? (
        <Before053 />
      ) : (
        <div className="max-w-3xl space-y-5">
          <Block title="In the trial">
            {inTrial.length > 0 && (
              <ul className="mb-6">
                {inTrial.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-4 border-t border-line py-3 first:border-t-0">
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-medium">{p.name}</span>
                      <span className="block text-[12px] text-muted">{!p.agreed_at ? "Hasn't agreed yet" : p.last_seen_at ? `Connected · last update ${when(p.last_seen_at)}` : "Agreed · computer not connected yet"}</span>
                    </span>
                    <RemovePerson id={p.id} name={p.name} />
                  </li>
                ))}
              </ul>
            )}
            <AddPerson people={members.filter((m) => !ids.has(m.id)).map((m) => ({ id: m.id, name: m.name }))} />
          </Block>
          <Block title="Office hours" note="Nothing before or after these hours is sent.">
            <OfficeHours hours={hours} />
          </Block>
        </div>
      )}
    </div>
  );
}
