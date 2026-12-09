// Columns of the Content Sheet (shared by the page, the grid and the server actions).
// A calendar post's own fields, in the order the team's sheets use; sheet-only columns (Content Pillar,
// Hook…) live in the post's `extra` list and show up as more columns after these.

export const SHEET_KINDS = ["post", "carousel", "story", "reel", "video", "design", "shoot", "other"];

export const SHEET_COLUMNS = [
  { key: "publish_on", label: "Date", width: 110 },
  { key: "kind", label: "Type", width: 110 },
  { key: "platform", label: "Platform", width: 130 },
  { key: "title", label: "Content idea", width: 240 },
  { key: "notes", label: "Notes", width: 180 },
  { key: "creative_brief", label: "Creative brief", width: 260 },
  { key: "creative_direction", label: "Creative direction", width: 240 },
  { key: "caption_direction", label: "Caption direction", width: 220 },
  { key: "caption", label: "Content copy", width: 260 },
  { key: "cta_objective", label: "CTA objective", width: 160 },
];

export const TEXT_FIELDS = ["title", "notes", "creative_brief", "creative_direction", "caption_direction", "caption", "cta_objective"];
export const LIMITS = { title: 200, notes: 4000, creative_brief: 4000, creative_direction: 4000, caption_direction: 2000, caption: 6000, cta_objective: 500 };

/** Tab-separated text from the clipboard (Google Sheets / Excel) → rows of cells; quoted cells may hold line breaks. */
export function parseTSV(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const s = String(text || "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === "\t") row.push(cell), (cell = "");
    else if (c === "\n") row.push(cell), rows.push(row), (row = []), (cell = "");
    else cell += c;
  }
  if (cell !== "" || row.length) row.push(cell), rows.push(row);
  return rows;
}
