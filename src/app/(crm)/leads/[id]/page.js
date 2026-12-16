import Link from "next/link";
import { notFound } from "next/navigation";
import Icon from "@/components/Icon";
import { Notes, OwnerPicker, StatusPicker } from "@/components/LeadEditor";
import MeetingsPanel from "@/components/MeetingsPanel";
import ProposalWorkspace from "@/components/ProposalWorkspace";
import { ClientLogin, OnboardButton } from "@/components/ClientAccess";
import { getBrandForLead } from "@/lib/brands";
import { getClientAccount } from "@/lib/clients";
import { Avatar, PageHeader, Panel, StagePill, StepTrack } from "@/components/ui";
import StatusBadge from "@/components/StatusBadge";
import Timeline from "@/components/Timeline";
import FollowUp from "@/components/FollowUp";
import LeadContacts from "@/components/LeadContacts";
import DeleteLead from "@/components/DeleteLead";
import LeadDetails from "@/components/LeadDetails";
import LeadNeeds from "@/components/LeadNeeds";
import LeadServices from "@/components/LeadServices";
import LeadInfoField from "@/components/LeadInfoField";
import { LEAD_SOURCES } from "@/lib/leadShare";
import { requireMember } from "@/lib/auth";
import LeadEmail from "@/components/LeadEmail";
import { readThread } from "@/lib/gmail";
import { getLead, listAssignees, listGuests, listMembers, openLeadCounts } from "@/lib/leads";
import {
  canSeeAllLeads,
  salesTeam,
  canAssign,
  canBookDiscovery,
  canBookProposal,
  canCreateLead,
  canEditLeadInfo,
  canEnterCommercials,
  canOnboard,
  canSetNeeds,
  canSeeLeads,
  isSalesHead,
  isStrategist,
  statusOptions,
} from "@/lib/permissions";
import { fmtDateTime, fullName } from "@/lib/format";
import { BUDGETS, DISCOVERY_STATUS, PROPOSAL_STATUS, STATUS_NAMES, statusColor } from "@/lib/constants";

export async function generateMetadata({ params }) {
  const { id } = await params;
  const me = await requireMember();
  const lead = await getLead(me, id);
  return { title: lead ? `${lead.code} · ${lead.brand || fullName(lead)}` : "Lead" };
}

function Detail({ label, icon, children }) {
  return (
    <div className="well flex min-w-0 items-start gap-3 p-4">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-panel text-muted shadow-[var(--card-shadow)]">
        <Icon name={icon} size={15} />
      </span>
      <div className="min-w-0">
        <dt className="text-xs text-muted">{label}</dt>
        <dd className="mt-0.5 break-words text-sm font-medium">{children || <span className="font-normal text-faint">—</span>}</dd>
      </div>
    </div>
  );
}

function QuickAction({ href, icon, label, external, primary }) {
  return (
    <a href={href} {...(external ? { target: "_blank", rel: "noreferrer" } : {})} className={`${primary ? "btn-primary" : "btn-ghost"} flex-1 sm:flex-none`}>
      <Icon name={icon} size={15} />
      {label}
    </a>
  );
}

function Section({ title, sub, children, action, id }) {
  return (
    <Panel title={title} sub={sub} action={action} className={id ? "scroll-mt-24 md:scroll-mt-6" : ""} id={id}>
      {children}
    </Panel>
  );
}

export default async function LeadPage({ params }) {
  const { id } = await params;
  const me = await requireMember(canSeeLeads);
  const [lead, members, assignees, openCounts, guestRows] = await Promise.all([
    getLead(me, id),
    listMembers({ activeOnly: true }),
    listAssignees(),
    canAssign(me) ? openLeadCounts() : {},
    listGuests(),
  ]);
  // Names only in the browser — the server looks the emails up when booking
  const guests = guestRows.map(({ id, name, is_default }) => ({ id, name, is_default }));
  if (!lead) notFound();
  const brand = canOnboard(me) ? await getBrandForLead(lead.id) : null;
  const account = brand ? await getClientAccount(brand.id) : null;
  const owner = members.find((m) => m.id === lead.assigned_to);
  const phone = lead.phone.replace(/[^\d+]/g, "");
  // wa.me needs the country code; 10-digit numbers are Indian
  const whatsapp = phone.replace(/^\+/, "").replace(/^0?(\d{10})$/, "91$1");
  // Newest proposal-deck PDF the bot made (one per version), shown with the lead's details for meetings
  const decks = (lead.proposal?.docs || []).filter((d) => d.kind === "output" && /\.pdf$/i.test(d.name));
  const deck = decks.at(-1);
  const approved = lead.proposal?.stage === "done";
  const editInfo = canEditLeadInfo(me);
  const extra = Array.isArray(lead.extra_contacts) ? lead.extra_contacts : [];
  // Emails sent from the CRM, one per Gmail thread, with the client's replies read from the sender's mailbox
  const sentMails = lead.events.filter((e) => e.type === "email_sent" && e.data?.thread_id).reverse();
  const threadIds = [...new Set(sentMails.map((e) => e.data.thread_id))].reverse().slice(0, 8);
  const threads = await Promise.all(
    threadIds.map(async (tid) => {
      const head = sentMails.find((e) => e.data.thread_id === tid);
      const messages = head.actor_id ? await readThread(head.actor_id, tid, head.data.from).catch(() => null) : null;
      return {
        id: tid,
        owner: head.actor_id,
        ownerName: head.actor?.name || "",
        subject: head.data.subject,
        to: head.data.to || [],
        sent: sentMails.filter((e) => e.data.thread_id === tid).map((e) => ({ id: e.id, at: e.created_at, by: e.actor?.name || "", text: e.data.body, files: e.data.files || [], cc: e.data.cc || [] })),
        messages,
      };
    })
  );
  const clientEmails = [...new Set([lead.email, ...extra.filter((c) => c.type === "email").map((c) => c.value)].map((e) => String(e || "").toLowerCase()).filter((e) => /^\S+@\S+\.\S+$/.test(e)))];

  return (
    <div className="page max-w-6xl">
      <PageHeader back={{ href: "/leads", label: "Leads" }} />

      {/* Header + key facts, so nobody has to scroll for the phone number */}
      <section className="rise card relative -mt-2 overflow-hidden">
        <span className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full blur-3xl" style={{ background: `color-mix(in srgb, ${statusColor(lead.status)} 22%, transparent)` }} />
        <div className="relative flex flex-wrap items-start justify-between gap-6 p-6 sm:p-8">
          <div className="flex min-w-0 items-start gap-4">
            <Avatar name={lead.brand || fullName(lead)} size={64} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <span className="code">{lead.code}</span>
                <span>Registered {fmtDateTime(lead.created_at)}</span>
              </div>
              <h1 className="mt-2 text-[30px] font-medium leading-tight tracking-[-0.02em] md:text-[40px]">{lead.brand || fullName(lead)}</h1>
              <div className="mt-3 flex flex-wrap items-center gap-2.5 text-sm text-muted">
                <StatusBadge status={lead.status} />
                <span>{lead.brand ? fullName(lead) : lead.email}</span>
                <span className="h-1 w-1 rounded-full bg-faint" />
                {owner ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Avatar name={owner.name} size={22} />
                    {owner.name}
                  </span>
                ) : lead.status === "Won" ? (
                  <span className="rounded-full bg-emerald-400/15 px-2.5 py-1 text-xs font-medium text-emerald-400">Client</span>
                ) : (
                  <span className="rounded-full bg-amber-400/15 px-2.5 py-1 text-xs font-medium text-amber-300">Unassigned</span>
                )}
              </div>
            </div>
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            {phone && <QuickAction href={`tel:${phone}`} icon="phone" label="Call" primary />}
            {phone && <QuickAction href={`https://wa.me/${whatsapp}`} icon="chat" label="WhatsApp" external />}
            {lead.email && <QuickAction href="#email" icon="mail" label="Email" />}
          </div>
        </div>

        <dl className="relative grid grid-cols-1 gap-2.5 px-6 pb-6 sm:grid-cols-2 sm:px-8 sm:pb-8 md:grid-cols-3">
          <Detail label="Services" icon="sparkle">
            <LeadServices leadId={lead.id} service={lead.service} canEdit={editInfo || canCreateLead(me) || lead.assigned_to === me.id} />
          </Detail>
          <Detail label="Budget" icon="rupee">
            <LeadInfoField leadId={lead.id} field="budget" value={lead.budget} canEdit={editInfo} options={BUDGETS}>
              {lead.budget}
            </LeadInfoField>
          </Detail>
          <Detail label="Location" icon="pin">
            <LeadInfoField leadId={lead.id} field="location" value={lead.location} canEdit={editInfo}>
              {lead.location}
            </LeadInfoField>
          </Detail>
          <Detail label="Phone" icon="phone">
            <LeadInfoField leadId={lead.id} field="phone" value={lead.phone} canEdit={editInfo}>
              {lead.phone && (
                <a href={`tel:${phone}`} className="hover:text-brand">
                  {lead.phone}
                </a>
              )}
            </LeadInfoField>
          </Detail>
          <Detail label="Email" icon="mail">
            <LeadInfoField leadId={lead.id} field="email" value={lead.email} canEdit={editInfo}>
              {lead.email && (
                <a href={`mailto:${lead.email}`} className="break-all hover:text-brand">
                  {lead.email}
                </a>
              )}
            </LeadInfoField>
          </Detail>
          <Detail label="Source" icon="link">
            <LeadInfoField leadId={lead.id} field="source" value={lead.source} canEdit={editInfo} options={LEAD_SOURCES}>
              <span>
                <span className="capitalize">{String(lead.source || "").replace(/_/g, " ")}</span>
                {lead.newsletter ? <span className="font-normal text-muted"> · newsletter</span> : null}
              </span>
            </LeadInfoField>
          </Detail>
        </dl>
        <div className="relative px-6 pb-6 sm:px-8 sm:pb-8">
          <LeadContacts leadId={lead.id} contacts={extra} canRemove={canSeeAllLeads(me) || isSalesHead(me)} />
        </div>
        {deck && (
          <div className="relative px-6 pb-6 sm:px-8 sm:pb-8">
            <div className={`flex flex-wrap items-center gap-4 rounded-2xl p-4 sm:p-5 ${approved ? "tint-green" : "tint-lavender"}`}>
              <span className="icon-tile h-12 w-12">
                <Icon name="file" size={20} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-medium">Proposal deck</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${approved ? "bg-emerald-500 text-white" : "bg-panel text-muted"}`}>
                    {approved ? "Approved" : "Draft — waiting for review"}
                  </span>
                  {decks.length > 1 && <span className="text-[11px] text-ink/60">v{decks.length}</span>}
                </div>
                <div className="mt-0.5 truncate text-xs text-ink/60">{deck.name}</div>
              </div>
              <div className="flex w-full gap-2 sm:w-auto">
                <a href={deck.href} target="_blank" rel="noreferrer" className="btn-primary flex-1 sm:flex-none">
                  <Icon name="external" size={14} /> Open PDF
                </a>
                <a href={`${deck.href}${deck.href.includes("?") ? "&" : "?"}download=${encodeURIComponent(deck.name)}`} className="btn-ghost flex-1 sm:flex-none">
                  <Icon name="upload" size={14} className="rotate-180" /> Download
                </a>
              </div>
            </div>
          </div>
        )}
        {(lead.details || canCreateLead(me)) && (
          <div className="relative px-6 pb-6 sm:px-8 sm:pb-8">
            <LeadDetails leadId={lead.id} details={lead.details} canEdit={canCreateLead(me)} />
          </div>
        )}
      </section>

      <div className="rise rise-2 mt-5 grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="flex min-w-0 flex-col gap-5">
          {canOnboard(me) && (brand || lead.status === "Won") && (
            <Section
              id="onboarding"
              title="Client"
              sub={brand?.stage === "active" ? "Onboarded — share the login with the brand" : "Marking the lead Won onboards the client"}
              action={
                brand?.stage === "active" ? (
                  <Link href={`/brands/${brand.id}`} className="btn-ghost btn-sm">
                    Open brand <Icon name="arrow" size={13} />
                  </Link>
                ) : null
              }
            >
              {brand?.stage === "active" && account ? <ClientLogin account={{ ...account, brand }} origin={process.env.CRM_URL || "https://inloophub.com"} /> : <OnboardButton leadId={lead.id} />}
            </Section>
          )}

          {Array.isArray(lead.needs) &&
            (lead.needs.length > 0 || (canSetNeeds(me) && STATUS_NAMES.indexOf(lead.status) >= STATUS_NAMES.indexOf(PROPOSAL_STATUS) && !["Lost", "No Response"].includes(lead.status))) && (
              <Section title="Client needs" sub={canSetNeeds(me) ? "What the client wants from us — pick before marking the lead Won" : "What the client wants from us"}>
                <LeadNeeds leadId={lead.id} needs={lead.needs} canEdit={canSetNeeds(me)} />
              </Section>
            )}

          <Section title="Status" sub="Click a stage to move the lead">
            <StatusPicker lead={lead} statuses={statusOptions(me)} />
          </Section>

          {!["Won", "Lost"].includes(lead.status) && (
            <Section title="Follow-up reminder" sub="When should you call them next? You'll get a notification on your phone.">
              <FollowUp leadId={lead.id} at={lead.follow_up_at || null} note={lead.follow_up_note || ""} />
            </Section>
          )}

          <Section title="Notes">
            <Notes lead={lead} />
          </Section>

          <Section id="email" title="Email" sub="Sent from your own Gmail — replies come to your inbox">
            <LeadEmail
              leadId={lead.id}
              emails={clientEmails}
              connected={Boolean(me.gmail_connected_at)}
              from={me.gmail_address || me.email}
              firstName={lead.first_name || ""}
              threads={threads}
              meId={me.id}
            />
          </Section>

          <Section title="Meetings" sub="Google Meet calls with the client">
            <MeetingsPanel
              lead={{ id: lead.id, status: lead.status, has_brief: Boolean(lead.brief.trim()), has_proposal: Boolean(lead.proposal) }}
              meetings={lead.meetings}
              me={{ id: me.id, role: me.role }}
              canDiscovery={canBookDiscovery(me, lead)}
              canProposal={canBookProposal(me, lead)}
              proposalReady
              clientEmails={clientEmails}
              connected={Boolean(me.calendar_connected_at)}
              domain={process.env.ALLOWED_DOMAIN}
              guests={guests}
            />
          </Section>

          {lead.proposal && (
            <Section id="proposal" title="Proposal" action={<StagePill stage={lead.proposal.stage} />}>
              <div className="mb-5">
                <StepTrack stage={lead.proposal.stage} />
              </div>
              <ProposalWorkspace proposal={lead.proposal} canPick={(isStrategist(me) || me.role === "admin") && !lead.proposal.strategist_id} canWork canCommercials={canEnterCommercials(me)} />
            </Section>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <Section title="Owner" action={lead.assigned_at ? <span className="text-[11px] text-faint">since {fmtDateTime(lead.assigned_at)}</span> : null}>
            <OwnerPicker
              lead={lead}
              members={members}
              assignees={canSeeAllLeads(me) ? assignees : assignees.filter((a) => [me.id, ...salesTeam(me)].includes(a.id))}
              canAssign={canAssign(me)}
              openCounts={openCounts}
            />
          </Section>
          <Section title="History" sub="Everything that happened on this lead">
            <Timeline events={lead.events} />
          </Section>
          {me.role === "admin" && !brand && <DeleteLead leadId={lead.id} label={`${lead.code} · ${lead.brand || fullName(lead)}`} />}
        </div>
      </div>
    </div>
  );
}
