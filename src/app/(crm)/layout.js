import { PhoneTabs, SideButton, Sidebar, TopBar } from "@/components/Nav";
import Logo from "@/components/Logo";
import { canUseAmigo } from "@/lib/amigo";
import MobileHeader, { AvatarMenu } from "@/components/MobileHeader";
import PushSetup from "@/components/PushSetup";
import ThemeToggle from "@/components/ThemeToggle";
import SwitchAccount from "@/components/SwitchAccount";
import FeedbackNote from "@/components/FeedbackNote";
import Celebration from "@/components/Celebration";
import AnnouncementPopup from "@/components/AnnouncementPopup";
import { unseenAnnouncements } from "@/lib/announcements";
import ClockButton from "@/components/ClockButton";
import IdlePopup from "@/components/IdlePopup";
import LiveRefresh from "@/components/LiveRefresh";
import PasteLists from "@/components/PasteLists";
import { unreadCounts } from "@/lib/chat";
import { unseenCelebrations } from "@/lib/brands";
import { taskBadge } from "@/lib/tasks";
import { getTheme } from "@/lib/theme";
import { chatUnread } from "@/lib/teamChat";
import { requirementCounts } from "@/lib/requirements";
import { requireMember } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { unreadNotifications } from "@/lib/notifications";
import { listFeeds } from "@/lib/leads";
import { canSeeActivityOf, myClock, trialIds } from "@/lib/activity";
import {
  canAssign,
  canAssignTasks,
  canAddLead,
  canCreateLead,
  canSeeAssets,
  canSeeLibrary,
  canManageTeam,
  canSeeBrands,
  canSeeBriefs,
  canSeeCalendar,
  canSeeLeads,
  canUseBots,
  canUseLeadBots,
  isMaker,
  isStrategist,
  canSeeReports,
} from "@/lib/permissions";
import { ROLES } from "@/lib/constants";

/** Work waiting on this member: open briefs for strategists, commercials for admin / ops. */
async function briefsBadge(me) {
  const staff = me.role === "admin" || me.role === "ops";
  let q = db().from("proposals").select("id", { count: "exact", head: true });
  if (staff) q = q.in("stage", ["awaiting_commercials", "proposal_review", "crl_failed", "proposal_failed"]);
  else if (isStrategist(me)) q = q.or(`strategist_id.is.null,and(strategist_id.eq.${me.id},stage.in.(picked_up,crl_failed))`);
  else return 0;
  const { count } = await q;
  return count || 0;
}

/** Leads nobody has called yet: "New Lead" ones given to me (and, for whoever assigns, the unassigned ones). */
async function newLeadsBadge(me) {
  let q = db().from("leads").select("id", { count: "exact", head: true }).eq("status", "New Lead");
  q = canAssign(me) ? q.or(`assigned_to.eq.${me.id},assigned_to.is.null`) : q.eq("assigned_to", me.id);
  const { count } = await q;
  return count || 0;
}

/** Feedback notes no admin has looked at yet (0 until migration 007 has run). */
async function newFeedback() {
  const { count, error } = await db().from("feedback").select("id", { count: "exact", head: true }).eq("status", "new");
  return error ? 0 : count || 0;
}

const initials = (name) =>
  String(name || "?")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

export default async function CrmLayout({ children }) {
  const me = await requireMember();
  // Everything the sidebar counts, fetched at the same time (one after another made every click slow)
  const brandUnread = async () => {
    const { data } = await db().from("brands").select("id");
    const unread = await unreadCounts(
      (data || []).map((b) => b.id),
      me.id,
    ).catch(() => ({}));
    return Object.values(unread).reduce((n, c) => n + c, 0);
  };
  const [tasksCount, feeds, reqs, briefCount, brandMsgs, feedbackCount, theme, celebrations, announcements, leadCount, chatCount, unread, [trial, clock]] = await Promise.all([
    taskBadge(me).catch(() => 0),
    listFeeds(me).catch(() => []),
    requirementCounts(me.id).catch(() => ({ badge: 0 })),
    canSeeBriefs(me) ? briefsBadge(me).catch(() => 0) : 0,
    canSeeBrands(me) ? brandUnread().catch(() => 0) : 0,
    me.role === "admin" ? newFeedback().catch(() => 0) : 0,
    getTheme(),
    unseenCelebrations(me).catch(() => []),
    unseenAnnouncements(me).catch(() => []),
    canSeeLeads(me) ? newLeadsBadge(me).catch(() => 0) : 0,
    chatUnread(me).catch(() => 0),
    unreadNotifications(me.id).catch(() => []),
    trialIds()
      .then(async (ids) => [ids, ids.includes(me.id) ? await myClock(me.id).catch(() => null) : null])
      .catch(() => [[], null]),
  ]);
  // Sidebar groups: your work, sales, clients, admin
  const main = [{ href: "/", label: "Overview", icon: "home" }];
  if (canUseAmigo(me)) main.push({ href: "/amigo", label: "Amigo", icon: "sparkle", tag: "AI" });
  if (canAssignTasks(me) || isMaker(me) || tasksCount) main.push({ href: "/tasks", label: canAssignTasks(me) ? "Tasks" : "My tasks", icon: "tasks", badge: tasksCount });
  if (canSeeCalendar(me)) main.push({ href: "/calendar", label: "Content calendar", icon: "calendar" });
  if (canSeeCalendar(me)) main.push({ href: "/sheet", label: "Content sheet", icon: "list" });
  if (canSeeLibrary(me)) main.push({ href: "/library", label: "Brand library", icon: "board" });
  main.push({ href: "/meetings", label: "Meetings", icon: "video" });
  main.push({ href: "/chat", label: "Chat", icon: "chat", badge: chatCount, tag: "New" });
  main.push({ href: "/mail", label: "Mail", icon: "mail" });
  // The trial: people in it, whoever heads them, and admins (who add people)
  if (me.role === "admin" || trial.some((id) => canSeeActivityOf(me, id))) main.push({ href: "/activity", label: "Work activity", icon: "clock" });
  main.push({ href: "/requirements", label: "Requirements", icon: "list", badge: reqs.badge });
  main.push({ href: "/announcements", label: "Announcements", icon: "speaker", badge: announcements.length });
  const sales = [];
  if (canSeeLeads(me)) sales.push({ href: "/leads", label: "Leads", icon: "leads", badge: leadCount });
  if (canSeeAssets(me)) sales.push({ href: "/assets", label: "Inloop Assets", icon: "brief" });
  if (canSeeBriefs(me)) sales.push({ href: "/briefs", label: "Proposals", icon: "brief", badge: briefCount });
  if (canAddLead(me)) sales.push({ href: "/leads/new", label: "New lead", icon: "plus" });
  const clients = [];
  if (canSeeBrands(me)) {
    clients.push({ href: "/brands", label: "Brands", icon: "brand" });
    clients.push({ href: "/messages", label: "Messages", icon: "chat", badge: brandMsgs });
  }
  // Bots run on their own, apart from the lead flow
  const bots = canUseBots(me) ? [{ href: "/bots", label: "CRL bot", icon: "sparkle" }, { href: "/bots/proposal", label: "Proposal bot", icon: "brief" }] : [];
  if (canUseLeadBots(me)) bots.push({ href: "/bots/linkedin", label: "LinkedIn leads", icon: "leads" }, { href: "/bots/reddit", label: "Reddit leads", icon: "chat" }, { href: "/bots/meta-ads", label: "Meta ads leads", icon: "sparkle" }, { href: "/bots/google-maps", label: "Google Maps leads", icon: "pin" }, { href: "/bots/real-estate", label: "Real estate leads", icon: "brand" });
  const admin = [];
  if (feeds.length) admin.push({ href: "/updates", label: "Updates", icon: "slack", badge: feeds.reduce((n, g) => n + g.unread, 0) });
  if (me.role === "admin") admin.push({ href: "/cover", label: "Cover for someone", icon: "refresh" });
  if (canSeeReports(me)) admin.push({ href: "/reports", label: "Daily report", icon: "chart" });
  if (canManageTeam(me)) admin.push({ href: "/team", label: "Team", icon: "team" });
  if (me.role === "admin") admin.push({ href: "/feedback", label: "Feedback", icon: "alert", badge: feedbackCount });
  // Heads see the groups they run, each with its own page
  const GROUP_ICON = { design: "board", video: "video", production: "video", development: "link", performance: "chart", social: "chat", strategy: "brief", sales: "leads", execution: "team" };
  const staffMe = me.role === "admin";
  const myGroups = [
    // "All groups" opens every team at a glance; the groups you head follow, each with its own page
    ...(staffMe || (me.ledGroups || []).length || (me.groups || []).length ? [{ href: "/groups", label: staffMe ? "All groups" : "My groups", icon: "team" }] : []),
    ...(me.ledGroups || []).map((g) => ({ href: `/groups/${g.id}`, label: g.name, icon: GROUP_ICON[g.kind] || "team" })),
  ];
  const groups = [
    { title: "Main", items: main },
    { title: "Groups", items: myGroups },
    { title: "Sales", items: sales },
    { title: "Clients", items: clients },
    { title: "Bots", items: bots },
    { title: "Admin", items: admin },
  ].filter((g) => g.items.length);
  const items = [...main, ...sales.filter((i) => i.href !== "/leads/new"), ...clients];
  const bottom = admin;
  const roleLabel = me.role === "member" ? me.groups.map((g) => g.name).join(" · ") || "Member" : ROLES.find((r) => r.id === me.role)?.label;

  const profile = {
    name: me.name,
    initials: initials(me.name),
    roleLabel,
    calendar: canSeeLeads(me) ? Boolean(me.calendar_connected_at) : null,
    domain: process.env.ALLOWED_DOMAIN,
    theme,
  };

  return (
    <div className="min-h-svh md:flex md:h-svh md:flex-col md:gap-2.5 md:p-2.5">
      <MobileHeader {...profile} unread={unread} clock={clock} />
      <TopBar
        logo={<Logo />}
        search={canSeeLeads(me)}
        right={
          <>
            {clock && <ClockButton since={clock.since} until={clock.until} onBreak={clock.onBreak} />}
            <ThemeToggle initial={theme} variant="icon" />
            <PushSetup variant="circle" unread={unread} />
            <AvatarMenu {...profile} />
          </>
        }
      />
      <div className="md:flex md:min-h-0 md:flex-1 md:gap-2.5">
        <Sidebar
          groups={groups}
          bottom={
            <>
              <SwitchAccount variant="side" domain={process.env.ALLOWED_DOMAIN} />
              <form action="/auth/signout" method="post">
                <SideButton type="submit" label="Logout" icon="logout" />
              </form>
            </>
          }
        />
        <div className="md:flex md:min-w-0 md:flex-1 md:flex-col md:gap-2.5">
          <div id="scroller" className="app-canvas min-w-0 md:min-h-0 md:flex-1 md:overflow-y-auto md:rounded-2xl md:border md:border-line">
            <main className="relative min-w-0 pb-[calc(env(safe-area-inset-bottom)+104px)] md:pb-6">{children}</main>
          </div>
          <footer className="hidden h-10 shrink-0 items-center justify-between rounded-2xl border border-line bg-panel px-4 text-[11px] text-muted md:flex">
            <span>
              © {new Date().getFullYear()} · Inloop <span className="text-faint">v2.0</span>
            </span>
            <span>
              by <span className="rounded-md border border-line bg-panel-2 px-1.5 py-0.5 font-medium text-ink">Inloop Media</span>
            </span>
          </footer>
        </div>
      </div>
      <PhoneTabs items={items.filter((it) => it.href !== "/leads/new")} bottom={bottom} />
      {me.role !== "admin" && <FeedbackNote />}
      <Celebration initial={celebrations} />
      <AnnouncementPopup initial={announcements} />
      {clock && <IdlePopup meId={me.id} idle={clock.idle} since={clock.since} />}
      <LiveRefresh meId={me.id} />
      <PasteLists />
    </div>
  );
}
