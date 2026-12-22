// Who runs a group. Plain functions, safe on the server and in the browser.
//
//   Admin → the co-founders' group (kind "execution") — its heads are the co-founders. Each has a title that comes
//   from the groups they run (titleOf): CGO runs sales (Arushi), COO runs design / video / production (Krrish),
//   CBO the rest — strategy, social… (Udit). The CBO shares approved work with clients.
//   Every other group "comes under" one co-founder (groups.owner_id) and can have its own heads
//   (groups.head_ids, any number) and team leads (groups.team_lead_ids, people in the group).
//   A group with no heads of its own is headed by the co-founder it comes under.
//
// Before migration 021 groups had one head (lead_id) and one team lead (team_lead_id); those still count.

const arr = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);

/** The group's own heads (not the CBO above it). */
export const ownHeadIds = (g) => {
  const h = arr(g?.head_ids);
  return h.length ? h : g?.lead_id ? [g.lead_id] : [];
};

/** Who heads the group day to day: its own heads, else the CBO it comes under. */
export const headIdsOf = (g) => {
  const own = ownHeadIds(g);
  return own.length ? own : g?.owner_id ? [g.owner_id] : [];
};

export const teamLeadIdsOf = (g) => {
  const t = arr(g?.team_lead_ids);
  return t.length ? t : g?.team_lead_id ? [g.team_lead_id] : [];
};

/** Heads + the CBO above it: everyone who runs this group. */
export const runnersOf = (g) => [...new Set([...headIdsOf(g), ...(g?.owner_id ? [g.owner_id] : [])])];

export const runsGroup = (g, memberId) => !!memberId && runnersOf(g).includes(memberId);

export const isOperationsGroup = (g) => g?.kind === "execution";

/** Co-founders: the heads of the co-founders' group(s). */
export const operationsHeadIds = (groups) => [...new Set((groups || []).filter(isOperationsGroup).flatMap(ownHeadIds))];

export const TITLES = { CGO: "Chief Growth Officer", CBO: "Chief Brand Officer", COO: "Chief Operating Officer" };

/** A co-founder's title ("CGO" / "COO" / "CBO"), or "" for everyone else. groups: every group. */
export function titleOf(groups, memberId) {
  if (!operationsHeadIds(groups).includes(memberId)) return "";
  const kinds = (groups || []).filter((g) => !isOperationsGroup(g) && runsGroup(g, memberId)).map((g) => g.kind);
  if (kinds.includes("sales")) return "CGO";
  if (["design", "video", "production"].some((k) => kinds.includes(k))) return "COO";
  return "CBO";
}

/** The CBO(s): who shares approved work with clients. */
export const cboIds = (groups) => operationsHeadIds(groups).filter((id) => titleOf(groups, id) === "CBO");

/** Co-founders' group first, then each CBO's groups, then the rest. */
export function sortGroups(groups) {
  const ops = operationsHeadIds(groups);
  const rank = (g) => (isOperationsGroup(g) ? 0 : g.owner_id && ops.includes(g.owner_id) ? 1 + ops.indexOf(g.owner_id) : 99);
  return [...(groups || [])].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
