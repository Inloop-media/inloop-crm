// RERA scrapers (plain fetch + regex, no login, no captcha): the newly registered real-estate projects in UP
// (up-rera.in) and Haryana (haryanarera.gov.in), and each project's builder contact from its public page.
// Public government data. Kept free of server-only imports so it can be tested on its own.

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";
const DAY = 864e5;

const decode = (s) =>
  String(s || "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const strip = (s) =>
  decode(String(s || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
/** Page → "a | b | c" text, good for "Label | value" lookups. */
const flat = (html) =>
  decode(
    String(html || "")
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]+>/g, " | "),
  ).replace(/(\s*\|\s*)+/g, " | ");
const rows = (html) => [...String(html).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => ({ raw: m[1], cells: [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => strip(c[1])) }));
/** "26-11-2026" / "26.11.2026" / "26/11/2026" → Date (India), or null. */
function day(s) {
  const m = String(s || "").match(/(\d{2})[-./](\d{2})[-./](\d{4})/);
  if (!m) return null;
  const d = new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function get(url, init = {}, timeout = 120000) {
  const res = await fetch(url, { ...init, headers: { "User-Agent": UA, ...(init.headers || {}) }, signal: AbortSignal.timeout(timeout), cache: "no-store" });
  if (!res.ok) throw new Error(`${new URL(url).host} said ${res.status}`);
  return res;
}

/** Government bodies register projects too — they don't hire agencies this way. */
export const GOVT = /\b(development authority|authority|awas|parishad|nigam|nagar palika|housing board|hsvp|huda|government|govt|yeida|gnida|cooperative|hudco|urban development corporation)\b/i;

/**
 * Big, well-known developers — they already have big agencies, so they're left out. Matched on the builder and
 * the project name (L&T builds as "International Green Scapes", Prateek as "Nymphea Infrastructure"…).
 */
export const BIG_BUILDERS =
  /\b(dlf|m3m|godrej|emaar|l ?& ?t|larsen|experion|signature ?global|signatureglobal|sobha|tata (?:housing|realty)|mahindra|lodha|macrotech|adani|birla|prestige|brigade|max estates|smart ?world|central park|bptp|elan|whiteland|krisumi|hero (?:realty|homes)|ats|ace (?:group|divino|starlit|parkway|hanei|terra|city)|gaursons|gaurs|mahagun|prateek|county group|eldeco|omaxe|puri (?:constructions|diplomatic)|bestech|tribeca|trump|conscient|vatika|ireo|tarc|anant raj|paras buildtech|raheja|ambience group|shapoorji|oberoi|puravankara|ashiana|bharti realty|supertech|amrapali|jaypee|unitech|ansal|bhutani|crc group|gulshan homz|sikka group|exotica housing|tulip infratech|silverglades|india ?bulls|indiabulls|sunteck|kolte|dosti|hiranandani|rustomjee|kalpataru|piramal|runwal|k ?raheja)\b/i;

/* ------------------------------ UP ------------------------------ */

const UP = "https://www.up-rera.in/";
const UP_CITY = { "gautam buddha nagar": "Noida", ghaziabad: "Ghaziabad" };

/** UP projects registered in the last `days` days, in Noida / Ghaziabad. */
export async function upNew(days = 60, now = Date.now()) {
  const home = await get(UP, {}, 60000);
  const cookie = (home.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
  const html = await home.text();
  const form = new URLSearchParams();
  for (const m of html.matchAll(/<input type="hidden" name="([^"]+)" id="[^"]*" value="([^"]*)"/g)) form.set(m[1], decode(m[2]));
  form.set("__EVENTTARGET", "ctl00$ContentPlaceHolder1$lnkRegisteredProjects");
  form.set("__EVENTARGUMENT", "");
  const res = await get(UP, { method: "POST", body: form, headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie, Referer: UP }, redirect: "follow" }, 200000);
  const list = await res.text();
  const out = [];
  for (const { raw, cells } of rows(list)) {
    if (cells.length < 9) continue;
    const city = UP_CITY[(cells[cells.length - 5] || "").toLowerCase()];
    if (!city) continue;
    const registered = day(cells[cells.length - 2]);
    if (!registered || now - registered.getTime() > days * DAY) continue;
    const reg = (cells.join(" ").match(/UPRERAPRJ[\w/]+/) || [])[0];
    const link = (raw.match(/href="(Projectsummary[^"]+)"/) || [])[1];
    if (!reg || !link) continue;
    out.push({
      source: "UP RERA",
      reg,
      builder: cells[1],
      project: cells[2].replace(/\(Default on QPR\)/i, "").trim(),
      type: cells[cells.length - 6],
      city,
      registered: registered.toISOString(),
      completion: cells[cells.length - 3],
      url: UP + decode(link),
    });
  }
  return out;
}

/** A UP project's public page: the builder's email, mobile, coordinator and address. */
export async function upDetail(url) {
  const t = flat(await (await get(url, {}, 60000)).text());
  const pick = (re) => (t.match(re) || [])[1]?.trim() || "";
  return {
    email: pick(/Email \| ([^\s|]+@[^\s|]+)/i),
    phone: pick(/Mobile Number \| (\+?\d[\d\s-]{8,})/i),
    phone2: pick(/Project Coordinator Number \| (\+?\d[\d\s-]{8,})/i),
    address: pick(/Promoter'?s Address \| ([^|]+)/i),
    website: pick(/Website \| ((?:https?:\/\/)?[\w-]+\.[\w.\/-]+)/i),
  };
}

/* ---------------------------- Haryana ---------------------------- */

const HR = "https://haryanarera.gov.in/";

function hrRows(html, district) {
  const out = [];
  for (const { raw, cells } of rows(html)) {
    if (cells.length < 8) continue;
    if ((cells[6] || "").toUpperCase() !== district) continue;
    const id = (raw.match(/searchprojectDetail\/(\d+)/) || [])[1];
    if (!id) continue;
    out.push({ id: Number(id), reg: cells[1].replace(/\s+DATED.*$/i, "").trim(), regRaw: cells[1], project: cells[3], builder: cells[4], location: cells[5], upto: cells[9] || "" });
  }
  return out;
}

/** Gurugram: the registration number carries the date ("… DATED 26.11.2026"). */
export async function gurugramNew(days = 60, now = Date.now()) {
  const html = await (await get(`${HR}admincontrol/registered_projects/2`, {}, 120000)).text();
  return hrRows(html, "GURUGRAM")
    .map((r) => ({ ...r, registered: day((r.regRaw.match(/DATED\s*([\d./-]{10})/i) || [])[1]) }))
    .filter((r) => r.registered && now - r.registered.getTime() <= days * DAY)
    .map((r) => ({
      source: "Haryana RERA",
      reg: r.reg,
      builder: r.builder,
      project: r.project,
      type: "",
      city: "Gurugram",
      registered: r.registered.toISOString(),
      completion: r.upto,
      url: `${HR}view_project/project_preview_open/${r.id}`,
    }));
}

/** Faridabad (HRERA Panchkula list): no date in the list, so take the latest ~`recent` registrations by number. */
export async function faridabadNew(recent = 60) {
  const html = await (await get(`${HR}admincontrol/registered_projects/1`, {}, 120000)).text();
  const seq = (reg) => Number((reg.match(/HRERA-PKL-[A-Z]+-(\d+)-\d{4}/) || [])[1]) || 0;
  const all = hrRows(html, "FARIDABAD");
  // The numbering runs across all of Haryana (Panchkula), so measure "latest" against every district
  const top = Math.max(0, ...[...html.matchAll(/HRERA-PKL-[A-Z]+-(\d+)-\d{4}/g)].map((m) => Number(m[1])));
  return all
    .filter((r) => seq(r.reg) > top - recent)
    .map((r) => ({
      source: "Haryana RERA",
      reg: r.reg,
      builder: r.builder,
      project: r.project,
      type: "",
      city: "Faridabad",
      registered: null,
      completion: r.upto,
      url: `${HR}view_project/project_preview_open/${r.id}`,
    }));
}

/** A Haryana project's public form: the builder's email, phone (shared in public), website, type, submission date. */
export async function hrDetail(url) {
  const t = flat(await (await get(url, {}, 60000)).text());
  const pick = (re) => (t.match(re) || [])[1]?.trim() || "";
  const mobile = pick(/Phone\(Mobile\) \| (\+?\d[\d\s-]{8,})/i);
  const landline = pick(/Phone\(Landline\) \| (\+?\d[\d\s-]{8,})/i);
  const web = pick(/Website \| ((?:https?:\/\/)?[\w-]+\.[\w.\/-]+)/i);
  return {
    email: pick(/Email ID \| ([^\s|]+@[^\s|]+)/i),
    phone: mobile || landline,
    phone2: mobile && landline && mobile !== landline ? landline : "",
    website: /^pan\b/i.test(web) ? "" : web,
    submitted: day(pick(/Submission Date : ([\d-]{10})/i))?.toISOString() || null,
    ...hrKind(t),
  };
}

/** What a Haryana project builds, from its planned spending on apartments / shops / plots (and the unit count). */
function hrKind(t) {
  const spend = { Apartments: 0, Shops: 0, Plots: 0 };
  for (const m of t.matchAll(/\b(Apartments|Shops|Plots) \| ((?:[\d.]+ \| )*[\d.]+)(?= \| |$)/g)) spend[m[1]] += m[2].split(" | ").reduce((a, n) => a + (Number(n) || 0), 0);
  const units = [...t.matchAll(/Apartment\/Shops\/Other Buildings \| [\d.]+ \| (\d+) \| \d+/g)].reduce((a, m) => a + Number(m[1]), 0);
  const plots = Number((t.match(/Number of plots in the project \|(?: [\d.]+ \|)*? Total \| (\d+)/) || [])[1]) || 0;
  const total = spend.Apartments + spend.Shops + spend.Plots;
  let type = "";
  if (total > 0) {
    const big = Object.entries(spend)
      .filter(([, v]) => v / total >= 0.25)
      .map(([k]) => k);
    type = big.length > 1 ? "Mixed" : { Apartments: "Residential", Shops: "Commercial", Plots: "Plotted" }[big[0]];
  } else if (plots > 0) type = "Plotted";
  return { type, units: plots || units || 0 };
}

/** A guess from the project's name when the form doesn't say. */
export const typeFromName = (name) =>
  /\b(business|square|mall|plaza|market|arcade|office|it park|cyber|hub|centre|center|commercial|retail|walk|galleria|tower[s]? one)\b/i.test(name)
    ? "Commercial"
    : /\b(plots?|colony|township)\b/i.test(name)
      ? "Plotted"
      : /\b(villas?|homes|residency|residences|apartments|heights|enclave|floors|estate|greens|bungalows|retreat|vista)\b/i.test(name)
        ? "Residential"
        : "";
