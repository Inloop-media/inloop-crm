import Link from "next/link";
import { MySetup } from "@/components/ActivityForms";
import { ActivityTop } from "@/components/ActivityCards";
import { requireMember } from "@/lib/auth";
import { officeHours, trialPeople } from "@/lib/activity";
import { redirect } from "next/navigation";

export const metadata = { title: "Your tracker · Work activity" };
export const dynamic = "force-dynamic";

// The person's own page: exactly what is shared and who sees it, then agree, connect, or stop.

const time = (t) => new Date(`2026-01-01T${t}:00Z`).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
const NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default async function ActivitySetupPage() {
  const me = await requireMember();
  const [{ people }, hours] = await Promise.all([trialPeople(), officeHours()]);
  const row = people.find((p) => p.member_id === me.id);
  if (!row) redirect("/activity");
  const on = [1, 2, 3, 4, 5, 6, 7].filter((d) => hours.days.includes(d % 7));
  const inARow = on.length > 2 && on.at(-1) - on[0] === on.length - 1;
  const days = inARow ? `${NAMES[on[0]]} to ${NAMES[on.at(-1) % 7]}` : on.map((d) => NAMES[d % 7]).join(", ");
  const lists = [
    ["Loop gets", ["The name of the app in front, such as Photoshop", "The name of the website in the tab in front, such as canva.com", "How long each was open, and how long the computer sat idle"]],
    ["Loop never gets", ["Page titles, full links or searches", "Anything you type, your chats or your files", "Screenshots, camera or microphone"]],
    ["Good to know", [`Only ${time(hours.open)} to ${time(hours.close)}: ${days}`, "You, the people who head your team, and the admins can see it", "Anything open for less than a minute in a day is not named", "Days are deleted after 90 days", "Personal websites you open in office hours show up by name too, in Safari and Firefox even from a private window"]],
  ];
  return (
    <div className="page">
      <ActivityTop
        eyebrow="Work activity · Trial"
        title="Your tracker"
        sub="Please read this before you say yes."
        right={
          <Link href="/activity" className="btn-ghost btn-sm">
            See your activity
          </Link>
        }
      />
      <div className="max-w-4xl space-y-5">
        <section className="card grid gap-7 p-6 md:grid-cols-3">
          {lists.map(([title, items]) => (
            <div key={title}>
              <h2 className="text-[15px] font-medium">{title}</h2>
              <ul className="mt-3 list-disc space-y-2 pl-4 text-[13px] leading-relaxed text-muted">
                {items.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>
        <MySetup agreed={!!row.agreed_at} connected={!!row.last_seen_at} />
      </div>
    </div>
  );
}
