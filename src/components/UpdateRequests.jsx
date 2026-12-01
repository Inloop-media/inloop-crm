// Home and My tasks: updates people are waiting for from me, and (admin, CBOs) the ones I asked for. Server component.
import Link from "next/link";
import { Section } from "@/components/Desk";
import { ReplyBox } from "@/components/AskUpdate";
import { updateRequests } from "@/lib/updateAsks";
import { canAskUpdate } from "@/lib/permissions";
import { ago } from "@/lib/format";

const first = (n) => String(n || "").split(" ")[0];

export default async function UpdateRequests({ me }) {
  const { forMe, byMe } = await updateRequests(me, { asker: canAskUpdate(me) }).catch(() => ({ forMe: [], byMe: [] }));
  if (!forMe.length && !byMe.length) return null;
  return (
    <>
      {forMe.length > 0 && (
        <Section title="Updates asked from you" count={forMe.length}>
          {forMe.map((a) => (
            <li key={a.id} className="pt-3">
              <ReplyBox taskId={a.task_id} ask={a} title={a.title} sub={a.brand} />
            </li>
          ))}
        </Section>
      )}
      {byMe.length > 0 && (
        <Section title="Updates you asked for" count={byMe.length}>
          {byMe.map((a) => (
            <li key={a.id} className="border-b border-line last:border-0">
              <Link href={`/tasks/${a.task_id}`} className="block py-2.5 hover:text-brand">
                <span className="block truncate text-[13px] font-medium">{a.title}</span>
                <span className="block truncate text-[12px] text-muted">
                  {first(a.to_name)} · {a.text}
                </span>
                {a.reply ? (
                  <span className="mt-0.5 line-clamp-2 text-[12.5px] text-emerald-500">{a.reply.text}</span>
                ) : (
                  <span className="mt-0.5 block text-[12px] text-amber-500">No reply yet · {ago(a.at)}</span>
                )}
              </Link>
            </li>
          ))}
        </Section>
      )}
    </>
  );
}
