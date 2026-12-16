// Turning a sheet of leads (Excel / CSV / Google Sheet) into CRM leads. Plain functions: they run in the
// browser for the preview and again on the server before anything is saved.
// Columns are found by their names, in any order: Name / First name / Last name, Phone / Mobile / WhatsApp,
// Email, Company / Brand, City / Location, Service / Requirement, Budget, Source, Notes / Remarks.
// Any other column is kept too, written into the lead's details as "Column: value".
import { LEAD_SOURCES, leadProblem, normalizeLead } from "@/lib/leadShare";

export const MAX_IMPORT = 1000;

// Header words → lead field. Checked in order, first match wins.
const HEADERS = [
  ["first_name", /^(first\s*name|fname|given\s*name)$/],
  ["last_name", /^(last\s*name|lname|surname|family\s*name)$/],
  ["name", /^(name|full\s*name|contact(\s*name|\s*person)?|client\s*name|lead\s*name|person)$/],
  ["phone", /(phone|mobile|contact\s*no|contact\s*number|number|whats\s*app|cell)/],
  ["email", /(e-?mail|mail\s*id)/],
  ["brand", /(company|brand|business|organi[sz]ation|firm|store|shop)/],
  ["location", /(city|location|address|area|state|place)/],
  ["service", /(service|requirement|interest|looking\s*for|need)/],
  ["budget", /(budget|amount|spend)/],
  ["source", /^(lead\s*)?source$/],
  ["details", /(note|remark|comment|detail|description|message)/],
];

const clean = (v) =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim();

/** Which field each column feeds (or null: kept in details under its own name). */
export function mapColumns(header) {
  const used = new Set();
  return header.map((h) => {
    const key = clean(h).toLowerCase();
    if (!key) return null;
    for (const [field, re] of HEADERS) {
      if (re.test(key) && (!used.has(field) || field === "details")) {
        used.add(field);
        return field;
      }
    }
    return null;
  });
}

/** The first row that looks like a header: at least one name-ish and one phone/email-ish column. */
function headerRow(rows) {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const f = mapColumns(rows[i] || []);
    if ((f.includes("name") || f.includes("first_name") || f.includes("brand")) && (f.includes("phone") || f.includes("email"))) return i;
  }
  return -1;
}

/** Phone numbers and emails as the duplicate check compares them. */
export const phoneKey = (p) => String(p || "").replace(/\D/g, "").slice(-10);
export const emailKey = (e) => String(e || "").trim().toLowerCase();

const FIELD_LABEL = { first_name: "First name", last_name: "Last name", name: "Name", phone: "Phone", email: "Email", brand: "Company", location: "City", service: "Service", budget: "Budget", source: "Source", details: "Notes" };

/**
 * rows: arrays of cells. Returns { leads, bad: [{ line, reason }], columns: [{ name, field }] } or { error }.
 * Rows with the same phone or email as an earlier row in the sheet are counted as repeats.
 */
export function rowsToLeads(rows) {
  const at = headerRow(rows || []);
  if (at < 0) return { error: "Couldn't find the header row. The sheet needs a Name (or Company) column and a Phone or Email column." };
  const header = rows[at].map(clean);
  const fields = mapColumns(header);
  const leads = [];
  const bad = [];
  const seen = new Set();
  let repeats = 0;
  for (let r = at + 1; r < rows.length; r++) {
    const cells = (rows[r] || []).map(clean);
    if (!cells.some(Boolean)) continue;
    const raw = {};
    const extra = [];
    fields.forEach((f, i) => {
      const v = cells[i];
      if (!v) return;
      if (f && f !== "details") raw[f] = raw[f] ? `${raw[f]}, ${v}` : v;
      else extra.push(f === "details" && /^(notes?|remarks?|details?)$/i.test(header[i]) ? v : `${header[i] || `Column ${i + 1}`}: ${v}`);
    });
    // No contact name but a company: use the company so the lead still has a name
    if (!raw.name && !raw.first_name && raw.brand) raw.name = raw.brand;
    const src = String(raw.source || "").toLowerCase().replace(/\s+/g, "_");
    const lead = normalizeLead({ ...raw, source: LEAD_SOURCES.includes(src) ? src : "sheet", details: extra.join("\n") });
    const problem = leadProblem(lead);
    if (problem) {
      bad.push({ line: r + 1, reason: problem.replace("Add the contact's first name.", "No name").replace("Add a phone number or an email.", "No phone or email") });
      continue;
    }
    const keys = [phoneKey(lead.phone), emailKey(lead.email)].filter((k) => k.length >= 6);
    if (keys.some((k) => seen.has(k))) {
      repeats++;
      continue;
    }
    keys.forEach((k) => seen.add(k));
    leads.push({ ...lead, line: r + 1 });
  }
  return {
    leads,
    bad,
    repeats,
    columns: header.map((name, i) => ({ name: name || `Column ${i + 1}`, field: fields[i] ? FIELD_LABEL[fields[i]] : "Notes" })).filter((c) => c.name),
  };
}
