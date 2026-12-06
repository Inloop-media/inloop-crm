import "server-only";
import { db } from "@/lib/supabase/server";
import { runnersOf, teamLeadIdsOf } from "@/lib/groups";
import { thisMonth } from "@/lib/calendar";

// Monthly calendar review (migration 044): the strategist sends a brand's month for review, the reviewer
// (a creative strategists' head / team lead, or an admin) approves it or asks for changes. Posts become
// tasks only once their month is approved. Months up to the current one that were never sent count as
// approved, so work already running isn't stopped. Before the migration nothing is blocked.
//
// Important dates per brand (festivals, launches, anniversaries) live here too.

export const REVIEW_STATUS = {
  draft: { label: "Not sent for review", tone: "muted" },
  in_review: { label: "Waiting for review", tone: "amber" },
  changes: { label: "Changes asked", tone: "rose" },
  approved: { label: "Approved", tone: "green" },
};

const missing = (error) => /calendar_months|brand_dates|does not exist|schema cache/i.test(String(error?.message || ""));

/** The review of one brand's month: { ready, status, reviewer, submitter, reviewedBy, note, submitted_at, reviewed_at, needed }. */
export async function monthReview(brandId, month) {
  const { data, error } = await db()
    .from("calendar_months")
    .select(
      "status, note, submitted_at, reviewed_at, reviewer:members!calendar_months_reviewer_id_fkey(id, name), submitter:members!calendar_months_submitted_by_fkey(id, name), checker:members!calendar_months_reviewed_by_fkey(id, name)"
    )
    .eq("brand_id", brandId)
    .eq("month", month)
    .maybeSingle();
  if (error) return { ready: false, status: "approved", needed: false };
  // Never sent: past and current months are treated as approved (they were planned before reviews existed)
  const status = data?.status || (month <= thisMonth() ? "approved" : "draft");
  return {
    ready: true,
    status,
    legacy: !data && status === "approved",
    reviewer: data?.reviewer || null,
    submitter: data?.submitter || null,
    reviewedBy: data?.checker || null,
    note: data?.note || "",
    submitted_at: data?.submitted_at || null,
    reviewed_at: data?.reviewed_at || null,
    needed: status !== "approved",
  };
}

/** { brandId: status } for several brands in a month (brand cards / plans overview). */
export async function monthReviews(brandIds, month) {
  if (!brandIds.length) return {};
  const { data, error } = await db().from("calendar_months").select("brand_id, status").in("brand_id", brandIds).eq("month", month);
  if (error) return {};
  return Object.fromEntries((data || []).map((r) => [r.brand_id, r.status]));
}

/** Why a post in this month can't be assigned yet ("" = it can). Admins can always assign. */
export async function reviewBlock(me, brandId, month) {
  if (me.role === "admin") return "";
  const r = await monthReview(brandId, month);
  if (!r.ready || !r.needed) return "";
  const who = r.reviewer?.name ? ` by ${r.reviewer.name}` : "";
  if (r.status === "in_review") return `Waiting for review${who}. Posts can be assigned once this month's calendar is approved.`;
  if (r.status === "changes") return `Changes were asked${who}. Fix the calendar and send it for review again.`;
  return "This month's calendar hasn't been sent for review yet. Once it's approved, posts can be assigned.";
}

/** Who can review calendars: admins, and the heads / team leads of the creative strategists. [{ id, name }] */
export async function calendarReviewers() {
  const [{ data: people }, { data: groups }] = await Promise.all([
    db().from("members").select("id, name, role").eq("active", true),
    db().from("groups").select("*").eq("kind", "strategy"),
  ]);
  const ids = new Set((people || []).filter((p) => p.role === "admin").map((p) => p.id));
  for (const g of groups || []) for (const id of [...runnersOf(g), ...teamLeadIdsOf(g)]) ids.add(id);
  return (people || [])
    .filter((p) => ids.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, admin: p.role === "admin" }))
    .sort((a, b) => Number(a.admin) - Number(b.admin) || a.name.localeCompare(b.name));
}

/** A brand's important dates (empty before migration 044). */
export async function brandDates(brandId) {
  const { data, error } = await db().from("brand_dates").select("id, date, title, kind, yearly, note").eq("brand_id", brandId).order("date");
  if (error) return missing(error) ? null : [];
  return data || [];
}
