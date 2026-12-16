import NewLeadForm from "@/components/NewLeadForm";
import { PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { notFound } from "next/navigation";
import { listAssignees } from "@/lib/leads";
import { canAddLead, canCreateLead, salesTeam } from "@/lib/permissions";

export const metadata = { title: "New lead" };

export default async function NewLeadPage() {
  const me = await requireMember();
  if (!canAddLead(me)) notFound();
  const exec = !canCreateLead(me);
  const staff = me.role === "admin" || me.role === "ops";
  // The sales head gives leads only to their own team
  const members = (await listAssignees()).filter((m) => staff || m.id === me.id || salesTeam(me).includes(m.id));
  return (
    <div className="page max-w-6xl">
      <PageHeader back={{ href: "/leads", label: "Leads" }} title="New lead" sub="For leads that didn't come through the website — calls, referrals, events." />
      <NewLeadForm members={exec ? [] : members} />
    </div>
  );
}
