"use client";
// The monthly review of a brand's content calendar (migration 044), shown above the calendar:
//   draft / changes → the planner picks a reviewer and presses "Send for review"
//   in review      → the reviewer (or an admin) presses "Approve" or "Ask for changes" (with a note)
//   approved       → posts can be assigned as tasks
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { reviewCalendarMonth, sendCalendarForReview } from "@/app/(crm)/calendar/actions";

const when = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const TONE = {
  draft: "bg-panel-2 text-muted",
  in_review: "bg-amber-400/15 text-amber-400",
  changes: "bg-rose-500/15 text-rose-400",
  approved: "bg-emerald-500/15 text-emerald-400",
};
const LABEL = { draft: "Not sent for review", in_review: "Waiting for review", changes: "Changes asked", approved: "Approved" };

export function ReviewPill({ status }) {
  if (!status) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium ${TONE[status] || TONE.draft}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {LABEL[status] || status}
    </span>
  );
}

export default function CalendarReview({ brandId, month, monthName, review, reviewers = [], meId, isAdmin, canEdit, count }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [who, setWho] = useState(review?.reviewer?.id || "");
  const [note, setNote] = useState(null); // null = closed; string = writing what to change
  if (!review?.ready || review.legacy) return null;
  const { status } = review;
  const mayReview = status === "in_review" && (review.reviewer?.id === meId || isAdmin);
  const run = (fn) =>
    start(async () => {
      setError("");
      const r = await fn().catch(() => ({ ok: false, error: "Couldn't save — check your internet and try again." }));
      if (!r.ok) return setError(r.error);
      setNote(null);
      router.refresh();
    });

  const line =
    status === "in_review"
      ? `Sent by ${review.submitter?.name || "the team"}${review.submitted_at ? ` · ${when.format(new Date(review.submitted_at))}` : ""} · reviewer: ${review.reviewer?.name || "—"}`
      : status === "approved"
        ? `Approved by ${review.reviewedBy?.name || "—"}${review.reviewed_at ? ` · ${when.format(new Date(review.reviewed_at))}` : ""}. Posts can be assigned as tasks.`
        : status === "changes"
          ? `${review.reviewedBy?.name || "The reviewer"} asked for changes. Fix them, then send it again.`
          : `Send ${monthName} for review once it's planned. Posts can be assigned after it's approved.`;

  return (
    <section className={`card flex flex-col gap-3 !rounded-3xl px-4 py-3 ${status === "in_review" && mayReview ? "shadow-[inset_0_0_0_1.5px_rgb(251_191_36/0.6)]" : ""}`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${TONE[status]}`}>
          <Icon name={status === "approved" ? "check" : "calendar"} size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
            Calendar review · {monthName} <ReviewPill status={status} />
          </div>
          <p className="text-xs text-muted">{line}</p>
        </div>

        {/* The reviewer's one job */}
        {mayReview && note === null && (
          <div className="flex gap-2">
            <button type="button" disabled={pending} onClick={() => setNote("")} className="btn-ghost btn-sm">
              <Icon name="edit" size={13} /> Ask for changes
            </button>
            <button type="button" disabled={pending} onClick={() => run(() => reviewCalendarMonth(brandId, month, "approved"))} className="btn-primary btn-sm">
              <Icon name="check" size={13} /> {pending ? "Saving…" : "Approve"}
            </button>
          </div>
        )}

        {/* The planner's one job */}
        {canEdit && (status === "draft" || status === "changes") && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <select className="field w-auto min-w-[170px] py-1.5 text-[13px]" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Who reviews it">
              <option value="">Who reviews it?</option>
              {reviewers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.admin ? " (admin)" : ""}
                </option>
              ))}
            </select>
            <button type="button" disabled={pending || !who || !count} onClick={() => run(() => sendCalendarForReview(brandId, month, who))} className="btn-primary btn-sm">
              <Icon name="arrow" size={13} /> {pending ? "Sending…" : status === "changes" ? "Send again" : "Send for review"}
            </button>
          </div>
        )}
      </div>

      {status === "changes" && review.note && (
        <p className="whitespace-pre-wrap break-words rounded-xl bg-rose-500/10 px-3 py-2 text-[13px] text-ink/90">
          <b className="font-medium text-rose-400">What to change: </b>
          {review.note}
        </p>
      )}
      {status === "approved" && review.note && <p className="whitespace-pre-wrap break-words text-[12.5px] text-muted">Note: {review.note}</p>}

      {note !== null && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => reviewCalendarMonth(brandId, month, "changes", note));
          }}
        >
          <textarea className="field resize-y" rows={3} maxLength={2000} autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="What needs to change? e.g. Swap the 12th reel for a festive post, tighten the captions…" />
          <div className="flex gap-2">
            <button disabled={pending || !note.trim()} className="btn-primary btn-sm">
              {pending ? "Sending…" : "Send back with changes"}
            </button>
            <button type="button" onClick={() => setNote(null)} className="btn-ghost btn-sm">
              Cancel
            </button>
          </div>
        </form>
      )}
      {canEdit && !count && (status === "draft" || status === "changes") && <p className="text-[11.5px] text-faint">Add the month&apos;s posts first.</p>}
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </section>
  );
}
