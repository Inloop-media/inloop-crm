import "server-only";
import { getBrand } from "@/lib/brands";
import { loadItems, monthLabel, validMonth } from "@/lib/calendar";
import { brandDates, monthReview, REVIEW_STATUS } from "@/lib/calendarReview";
import { datesByDay, dateKind } from "@/lib/brandDates";
import { TASK_STATUSES, platformLabel, taskKindLabel } from "@/lib/constants";

// One brand's content calendar for a month, flattened for the download (CSV for Excel) and the print page (PDF).

const dayFmt = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
export const fmtDay = (k) => dayFmt.format(new Date(`${k}T00:00:00Z`));

function stateLabel(i) {
  if (i.status === "posted") return "Posted";
  if (i.task?.status === "done") return "Approved · to post";
  if (i.task) return i.task.status === "completed" ? "In review" : TASK_STATUSES[i.task.status]?.label || "Assigned";
  return "Not assigned";
}

export const EXPORT_COLUMNS = [
  ["date", "Date"],
  ["day", "Day"],
  ["platform", "Platform"],
  ["type", "Type"],
  ["title", "Content idea"],
  ["creative_brief", "Creative brief"],
  ["creative_direction", "Creative direction"],
  ["caption_direction", "Caption direction"],
  ["caption", "Content copy / caption"],
  ["cta", "CTA objective"],
  ["refs", "References"],
  ["notes", "Notes"],
  ["status", "Status"],
  ["assignee", "Made by"],
  ["post_url", "Post link"],
];

/** null if the brand doesn't exist. */
export async function calendarMonthExport(brandId, monthParam) {
  const month = validMonth(monthParam);
  const brand = await getBrand(brandId);
  if (!brand) return null;
  const [items, dates, review] = await Promise.all([loadItems([brand.id], month), brandDates(brand.id), monthReview(brand.id, month)]);
  const rows = items.map((i) => ({
    date: i.publish_on,
    day: fmtDay(i.publish_on),
    platform: platformLabel(i.platform || ""),
    type: taskKindLabel(i.kind),
    title: i.title || "",
    creative_brief: i.creative_brief || "",
    creative_direction: i.creative_direction || "",
    caption_direction: i.caption_direction || "",
    caption: i.caption || "",
    cta: i.cta_objective || "",
    refs: (i.refs || []).join("\n"),
    notes: i.notes || "",
    status: stateLabel(i),
    assignee: i.task?.assignee?.name || "",
    post_url: i.post_url || "",
  }));
  const byDay = datesByDay(dates || [], month);
  const keyDates = Object.keys(byDay)
    .sort()
    .flatMap((day) => byDay[day].map((d) => ({ day, label: fmtDay(day), title: d.title, kind: dateKind(d.kind).label, note: d.note || "" })));
  return { brand: { id: brand.id, name: brand.name }, month, monthName: monthLabel(month), rows, keyDates, review: review.ready ? REVIEW_STATUS[review.status]?.label || "" : "" };
}

const cell = (v) => {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV text (with a BOM so Excel reads ₹, emoji and Hindi correctly). */
export function toCsv(data) {
  const lines = [[`${data.brand.name} — content calendar`, data.monthName, data.review ? `Review: ${data.review}` : ""].map(cell).join(",")];
  lines.push("");
  lines.push(EXPORT_COLUMNS.map(([, h]) => cell(h)).join(","));
  for (const r of data.rows) lines.push(EXPORT_COLUMNS.map(([k]) => cell(r[k])).join(","));
  if (data.keyDates.length) {
    lines.push("", cell("Important dates"), ["Date", "Day", "What", "Kind", "Note"].map(cell).join(","));
    for (const d of data.keyDates) lines.push([d.day, d.label, d.title, d.kind, d.note].map(cell).join(","));
  }
  return "﻿" + lines.join("\r\n");
}
