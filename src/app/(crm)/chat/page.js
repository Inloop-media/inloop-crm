// Chat: channels, direct messages and group messages in one place (like Slack, built into LOOP).
import ChatApp from "@/components/chat/ChatApp";
import { requireMember } from "@/lib/auth";
import { openChannel, sidebar } from "@/lib/teamChat";

export const metadata = { title: "Chat" };

export default async function ChatPage({ searchParams }) {
  const { c, t, m } = await searchParams;
  const me = await requireMember();
  // A channel asked for by its link opens alongside the list
  const [side, asked] = await Promise.all([sidebar(me), c ? openChannel(me, c) : null]);
  if (!side.ok)
    return (
      <div className="page">
        <div className="card mx-auto max-w-md p-6 text-center text-sm text-muted">{side.error}</div>
      </div>
    );
  // Open the channel asked for, else #general (or the first one)
  const first = side.channels.find((x) => x.name === "general") || side.channels[0] || side.dms[0];
  // Phones start on the list when no channel was asked for; computers show #general beside it
  const opened = c ? asked : first ? await openChannel(me, first.id) : null;
  return (
    <div className="page chat-fill md:h-full">
      <ChatApp
        me={{ id: me.id, name: me.name, admin: me.role === "admin" }}
        initialSide={side}
        initialChannel={opened?.ok ? opened : null}
        startOnList={!c}
        threadId={t || ""}
        focusId={m || ""}
      />
    </div>
  );
}
