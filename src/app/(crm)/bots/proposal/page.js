import { PageTop } from "@/components/Desk";
import ProposalBot from "@/components/ProposalBot";
import { requireMember } from "@/lib/auth";
import { listBotRuns, PROPOSAL_MIGRATION, recentCrlLinks } from "@/lib/bots";
import { canUseBots } from "@/lib/permissions";

export const metadata = { title: "Proposal bot" };

export default async function ProposalBotPage() {
  await requireMember(canUseBots);
  const [{ runs, migration }, crlLinks] = await Promise.all([listBotRuns("proposal"), recentCrlLinks().catch(() => [])]);
  return (
    <div className="page">
      <PageTop title="Proposal bot" sub="Make a proposal deck on its own — for a new client or anything outside the leads flow." />
      {migration ? <p className="card p-6 text-[13px] text-muted">{PROPOSAL_MIGRATION}</p> : <ProposalBot runs={runs} crlLinks={crlLinks} />}
    </div>
  );
}
