"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireMember } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { pingLive } from "@/lib/live";
import { pushTo } from "@/lib/push";
import { runnersOf } from "@/lib/groups";
import { canImportLeads, isSalesHead, salesTeam } from "@/lib/permissions";
import { MAX_IMPORT, emailKey, phoneKey } from "@/lib/leadImport";
import { leadProblem, normalizeLead } from "@/lib/leadShare";

const isStaff = (me) => me.role === "admin" || me.role === "ops";

/**
 * Read a Google Sheet shared by link ("Anyone with the link can view") as CSV text.
 * Only docs.google.com spreadsheet links are fetched.
 */
export async function fetchLeadSheet(link) {
  const me = await requireMember();
  if (!canImportLeads(me)) return { ok: false, error: "Only the sales team can upload leads." };
  let url;
  try {
    url = new URL(String(link || "").trim());
  } catch {
    return { ok: false, error: "Paste the Google Sheet link." };
  }
  const id = url.hostname === "docs.google.com" && url.pathname.match(/^\/spreadsheets\/d\/([\w-]{20,})/)?.[1];
  if (!id) return { ok: false, error: "That isn't a Google Sheets link (it should start with docs.google.com/spreadsheets)." };
  const gid = url.searchParams.get("gid") || url.hash.match(/gid=(\d+)/)?.[1] || "0";
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`, { redirect: "follow", cache: "no-store" }).catch(() => null);
  const type = res?.headers.get("content-type") || "";
  if (!res || !res.ok || !/text\/csv|text\/plain|application\/octet-stream/.test(type)) {
    return { ok: false, error: 'Couldn\'t open the sheet. In Google Sheets click Share → General access → "Anyone with the link" (Viewer), then try again. Or download it as .xlsx / .csv and upload the file.' };
  }
  const text = await res.text();
  if (text.length > 3_000_000) return { ok: false, error: "That sheet is too big. Split it into smaller sheets (up to 1,000 leads each)." };
  return { ok: true, text };
}

/** Active members of a sales group: the only people leads can go to. */
async function salesPeople() {
  const { data } = await db().from("members").select("id, name, active, group_members(group:groups(kind))").eq("active", true);
  return (data || []).filter((m) => (m.group_members || []).some((g) => g.group?.kind === "sales"));
}

/**
 * Save leads read from a sheet. A sales executive's leads go to them; the sales head and admin / ops pick who
 * gets them (or nobody). Leads already in the CRM (same phone or email) are skipped.
 */
export async function importLeads(input, assignee = "") {
  const me = await requireMember();
  if (!canImportLeads(me)) return { ok: false, error: "Only the sales team can upload leads." };
  const list = Array.isArray(input) ? input.slice(0, MAX_IMPORT) : [];
  if (!list.length) return { ok: false, error: "No leads to add." };

  // Who gets them
  const staff = isStaff(me);
  const head = isSalesHead(me);
  let to = staff || head ? String(assignee || "") : me.id;
  if (to) {
    const people = await salesPeople();
    if (!people.some((p) => p.id === to)) return { ok: false, error: "Leads can only go to active members of a sales group." };
    if (!staff && to !== me.id && !salesTeam(me).includes(to)) return { ok: false, error: "You can only give leads to people in your team." };
  }

  // Skip anyone already in the CRM
  const { data: have } = await db().from("leads").select("phone, email").limit(50000);
  const known = new Set((have || []).flatMap((l) => [phoneKey(l.phone), emailKey(l.email)]).filter((k) => k.length >= 6));
  const rows = [];
  let already = 0;
  let bad = 0;
  for (const raw of list) {
    const lead = normalizeLead(raw);
    if (leadProblem(lead)) {
      bad++;
      continue;
    }
    const keys = [phoneKey(lead.phone), emailKey(lead.email)].filter((k) => k.length >= 6);
    if (keys.some((k) => known.has(k))) {
      already++;
      continue;
    }
    keys.forEach((k) => known.add(k));
    rows.push({ ...lead, ...(to ? { assigned_to: to, assigned_at: new Date().toISOString() } : {}) });
  }
  if (!rows.length) return { ok: true, added: 0, already, bad };

  const ids = [];
  for (let i = 0; i < rows.length; i += 200) {
    const { data, error } = await db().from("leads").insert(rows.slice(i, i + 200)).select("id");
    if (error) return { ok: false, error: `Saved ${ids.length} before an error: ${error.message}`, added: ids.length };
    ids.push(...(data || []).map((d) => d.id));
  }
  await db()
    .from("lead_events")
    .insert(ids.map((id) => ({ lead_id: id, actor_id: me.id, type: "created", data: { source: `sheet · uploaded by ${me.name}` } })));

  // Tell the sales head(s) when an executive adds leads, and the executive when someone gives them leads
  after(async () => {
    const { data: groups } = await db().from("groups").select("*").eq("kind", "sales");
    const heads = [...new Set((groups || []).flatMap(runnersOf))].filter((id) => id !== me.id);
    const n = `${ids.length} lead${ids.length === 1 ? "" : "s"}`;
    if (heads.length) await pushTo(heads, { title: `📥 ${me.name} added ${n} from a sheet`, body: "Open Leads to see them", url: "/leads?view=list", tag: `lead-import-${me.id}` });
    if (to && to !== me.id) await pushTo([to], { title: `📥 ${n} assigned to you`, body: `Uploaded by ${me.name}`, url: "/leads?view=list", tag: `lead-import-${to}` });
  });
  revalidatePath("/leads");
  revalidatePath("/");
  pingLive("leads");
  return { ok: true, added: ids.length, already, bad };
}
