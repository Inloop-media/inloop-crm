import LeadImport from "@/components/LeadImport";
import { PageHeader } from "@/components/ui";
import { requireMember } from "@/lib/auth";
import { listAssignees } from "@/lib/leads";
import { canImportLeads, isSalesHead, salesTeam } from "@/lib/permissions";

export const metadata = { title: "Upload leads" };

export default async function LeadImportPage() {
  const me = await requireMember(canImportLeads);
  const staff = me.role === "admin" || me.role === "ops";
  const picks = staff || isSalesHead(me);
  // Admin / ops give them to anyone in sales; the sales head to their team; an executive's come to them
  const people = picks ? (await listAssignees()).filter((m) => staff || m.id === me.id || salesTeam(me).includes(m.id)) : [];
  return (
    <div className="page max-w-6xl">
      <PageHeader back={{ href: "/leads", label: "Leads" }} title="Upload leads" sub="Add many leads at once from a Google Sheet link or an Excel / CSV file." />
      <LeadImport people={people.map((p) => ({ id: p.id, name: p.name }))} forMe={!picks} />
    </div>
  );
}
