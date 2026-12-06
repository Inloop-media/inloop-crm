// Brand important dates on a month. Plain functions, safe on the server and in the browser.

export const DATE_KINDS = [
  { id: "festival", label: "Festival", color: "#f59e0b" },
  { id: "launch", label: "Launch", color: "#22c55e" },
  { id: "anniversary", label: "Anniversary", color: "#ec4899" },
  { id: "sale", label: "Sale / offer", color: "#38bdf8" },
  { id: "other", label: "Other", color: "#a78bfa" },
];
export const dateKind = (id) => DATE_KINDS.find((k) => k.id === id) || DATE_KINDS[DATE_KINDS.length - 1];

/** { "2026-12-25": [date, …] } for the dates that fall in this month ("YYYY-MM"); yearly ones repeat every year. */
export function datesByDay(dates, month) {
  const out = {};
  const [y, m] = month.split("-");
  for (const d of dates || []) {
    const [dy, dm, dd] = String(d.date).split("-");
    if (dm !== m || (!d.yearly && dy !== y)) continue;
    if (d.yearly && dy > y) continue; // not started yet
    // 29 Feb in a non-leap year shows on 28 Feb
    const leap = (Number(y) % 4 === 0 && Number(y) % 100 !== 0) || Number(y) % 400 === 0;
    const day = m === "02" && dd === "29" && !leap ? "28" : dd;
    (out[`${y}-${m}-${day}`] ||= []).push(d);
  }
  return out;
}
