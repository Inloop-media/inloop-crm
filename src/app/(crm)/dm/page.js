// Direct messages: talk one-to-one with your head, your team, or the other heads.
import Icon from "@/components/Icon";
import DirectChat from "@/components/DirectChat";
import DmList from "@/components/DmList";
import { requireMember } from "@/lib/auth";
import { dmContacts, loadConversation, threads } from "@/lib/dm";
import { canCreateLead, isSales, salesTeam } from "@/lib/permissions";
import { listAssignees } from "@/lib/leads";

export const metadata = { title: "Direct messages" };

function preview(m, meId) {
  const you = m.from_id === meId ? "You: " : "";
  if (m.kind === "lead") return `${you}🟢 Lead · ${m.meta?.brand || m.meta?.name || ""}`;
  if (m.body) return you + m.body;
  return `${you}📎 ${(m.attachments || []).length > 1 ? `${m.attachments.length} files` : m.attachments?.[0]?.name || "File"}`;
}

export default async function DmPage({ searchParams }) {
  const { with: withId, m: focusId } = await searchParams;
  const me = await requireMember();
  const [contacts, byOther] = await Promise.all([dmContacts(me), threads(me.id)]);
  // Conversations with recent messages first, then everyone else in the usual order (heads first)
  const list = [...contacts].sort((a, b) => {
    const ta = byOther[a.id]?.last.created_at || "";
    const tb = byOther[b.id]?.last.created_at || "";
    return tb.localeCompare(ta) || a.rank - b.rank || a.name.localeCompare(b.name);
  });
  const other = contacts.find((c) => c.id === withId) || null;
  const initial = other ? await loadConversation(me.id, other.id) : [];
  const canAddLeads = canCreateLead(me);
  // Sales executives share leads with their head; a head can also pass one to another head
  const canShareLead = Boolean(other) && isSales(me) && !canAddLeads;
  // Who the sales head can give a published lead to: themselves and their team (admin / ops: all of sales)
  const staff = me.role === "admin" || me.role === "ops";
  const assignees = canAddLeads && other ? (await listAssignees()).filter((m) => staff || m.id === me.id || salesTeam(me).includes(m.id)).map((m) => ({ id: m.id, name: m.name })) : [];

  return (
    <div className="page">
      <div className="rise card grid h-[calc(100svh-150px)] min-h-[520px] overflow-hidden p-0 md:grid-cols-[320px_minmax(0,1fr)]">
        {/* People */}
        <aside className={`min-h-0 flex-col border-line md:flex md:border-r ${other ? "hidden" : "flex"}`}>
          <div className="border-b border-line px-4 py-3.5">
            <h1 className="text-[17px] font-semibold tracking-tight">Direct messages</h1>
            <p className="text-xs text-muted">Your manager, your team and the other managers.</p>
          </div>
          <DmList people={list.map((c) => ({ id: c.id, name: c.name, label: c.label, last: byOther[c.id]?.last.created_at || "", preview: byOther[c.id] ? preview(byOther[c.id].last, me.id) : "", unread: byOther[c.id]?.unread || 0 }))} activeId={other?.id || ""} meId={me.id} />
        </aside>

        {/* The conversation */}
        <section className={`min-h-0 ${other ? "flex" : "hidden md:flex"} flex-col`}>
          {other ? (
            <DirectChat key={other.id} meId={me.id} focusId={focusId || ""} other={other} initial={initial} canAddLeads={canAddLeads} canShareLead={canShareLead} assignees={assignees} />
          ) : (
            <div className="m-auto max-w-xs p-6 text-center text-sm text-muted">
              <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-panel-2 text-brand">
                <Icon name="chat" size={20} />
              </div>
              Pick someone on the left to start a conversation.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
