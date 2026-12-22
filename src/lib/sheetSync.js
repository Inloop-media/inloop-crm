// The strategists' own Google Sheet (one file, a tab per brand) against the content calendar: which posts are
// new, which changed, which were taken out. Pure — no database and nothing saved here, so what's shown for
// review is exactly what gets applied (see lib/contentSheet.js and the calendar actions).
import { createHash } from "node:crypto";
import { findHeader, parseDay, parseType, rowsToItems } from "@/lib/sheetImport";
import { LIMITS, TEXT_FIELDS } from "@/lib/sheetColumns";

export const FIELD_LABEL = {
  publish_on: "Date",
  kind: "Type",
  platform: "Platform",
  title: "Content idea",
  notes: "Notes",
  creative_brief: "Creative brief",
  creative_direction: "Creative direction",
  caption_direction: "Caption direction",
  caption: "Content copy",
  cta_objective: "CTA",
  refs: "References",
  extra: "Other columns",
};
const FIELDS = Object.keys(FIELD_LABEL);

const squash = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
const plain = (v) => String(v ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const hash = (v) => createHash("sha1").update(String(v)).digest("base64url").slice(0, 10);
const DAY = 864e5;
const gap = (a, b) => (a && b ? Math.abs(Date.parse(a) - Date.parse(b)) / DAY : 0); // no date yet: counts as near
const addDays = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);

// Columns about the work itself, not the post: the CRM has its own status and tasks
const OWN = /^(status|work status|task id.*|remarks?|drive link|date|day|deliv.*|updated deliv.*|product link)$/i;
const isRef = (label) => /^(references?|refs?|links?|inspiration)\s*\d*$/i.test(squash(label));

/** Is this a tab with a content calendar in it? (not the client drive links or the ads tabs) */
export const isCalendarTab = (name, rows) => !/client drive|\bads?\b/i.test(name) && Boolean(findHeader(rows || []));

/** The brand a tab is about, by name ("CAL-Moneshrey" → Monshrey). brands: [{ id, name }]. "" if none is close. */
export function guessBrand(tab, brands) {
  const key = (v) => String(v).toLowerCase().replace(/[^a-z0-9]/g, "");
  const t = key(String(tab).replace(/^\s*cal(endar)?\s*[-–—:]\s*/i, ""));
  const far = (a, b) => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  };
  const best = brands.map((b) => ({ id: b.id, n: far(t, key(b.name)) })).sort((a, b) => a.n - b.n)[0];
  return best && t.length >= 4 && best.n <= Math.min(2, Math.floor(t.length / 4)) ? best.id : "";
}

/**
 * A tab's posts. The team's tabs hold several blocks one under the other, some with their own header row, and
 * dates are often written without a year ("2 Jan, Fri") — the year that puts the day closest to today is taken.
 * A row is a post once its idea (or brief) is written; rows with only links are still planning. A post without
 * a date comes with publish_on "" — it is never given another row's date.
 */
export function tabPosts(rows, today) {
  const near = (raw) => {
    if (squash(raw) === "" || /https?:/i.test(String(raw))) return null;
    if (raw instanceof Date || typeof raw === "number" || /\d{4}/.test(String(raw))) return parseDay(raw, today.slice(0, 7));
    const y = Number(today.slice(0, 4));
    return [y, y - 1, y + 1].map((x) => parseDay(raw, `${x}-${today.slice(5, 7)}`)).filter(Boolean).sort((a, b) => gap(a, today) - gap(b, today))[0] || null;
  };
  const words = (v) => {
    const t = squash(v);
    return /^(https?:\/\/|www\.|instagram\.com)\S*$/i.test(t) ? "" : t;
  };
  const heads = []; // header rows so far, nearest first
  let head = null;
  const seen = new Set();
  const items = [];
  (rows || []).forEach((r) => {
    const h = findHeader([r]);
    if (h) {
      head = { row: r, map: h.map, col: h.map.indexOf("publish_on") };
      return void heads.unshift(head);
    }
    if (!head) return;
    // Some rows still follow an earlier header's columns: use the header that finds a date in its date column
    head = [head, ...heads].find((x) => near(r[x.col])) || head;
    const cell = (f) => (head.map.includes(f) ? r[head.map.indexOf(f)] : "");
    const idea = words(cell("title"));
    if ((!idea && !words(cell("creative_brief"))) || /^content ideas?\b/i.test(idea)) return;
    const day = near(r[head.col]);
    // "Story" is sometimes written under Date when there's no date yet
    const type = squash(cell("kind")) || (!day && /^(static|post|reel|story|carousel|video)$/i.test(squash(r[head.col])) ? squash(r[head.col]) : "");
    const copy = [...r];
    copy[head.col] = day || "2000-01-01";
    if (!idea && head.map.includes("title")) copy[head.map.indexOf("title")] = "";
    const [item] = rowsToItems([head.row, copy], today.slice(0, 7)).items;
    if (!item) return;
    const post = clean({ ...item, kind: type ? parseType(type) : "", publish_on: day || "" });
    const id = `${day} ${post.kind} ${plain(post.title)}`;
    if (seen.has(id)) return; // the same post written twice
    seen.add(id);
    items.push(post);
  });
  return items;
}

function clean(p) {
  const out = { publish_on: p.publish_on, kind: p.kind, ...(p.platform && { platform: p.platform }) };
  for (const f of TEXT_FIELDS) out[f] = String(p[f] ?? "").trim().slice(0, LIMITS[f]);
  out.refs = [...new Set((p.refs || []).map((r) => r.slice(0, 500)))].slice(0, 20);
  out.extra = (p.extra || []).filter((x) => squash(x.value) && !OWN.test(squash(x.label))).map((x) => ({ label: x.label, value: x.value.slice(0, 4000) }));
  return out;
}

/** One field as comparable text. The calendar keeps "Reference 1…" of older imports in `extra`; they count as references. */
function valueOf(p, f) {
  if (f === "refs") return [...new Set([...(p.refs || []), ...(p.extra || []).filter((x) => isRef(x.label)).map((x) => x.value)].flatMap((r) => String(r).split(/\s*\n\s*/)).map(squash).filter(Boolean))].sort().join("\n");
  if (f === "extra")
    return (p.extra || [])
      .filter((x) => squash(x.value) && !OWN.test(squash(x.label)) && !isRef(x.label))
      .map((x) => `${plain(x.label)}: ${squash(x.value)}`)
      .sort()
      .join("\n");
  return squash(p[f]);
}
const hashes = (p) => Object.fromEntries(FIELDS.filter((f) => !["platform", "publish_on", "kind"].includes(f) || p[f]).map((f) => [f, hash(valueOf(p, f))]));

/**
 * Pair sheet rows with calendar posts: by last sync, then idea, then brief. A row with another idea is another
 * post, even on the same day — unless that post came from the sheet and only its idea was reworded.
 */
function pair(posts, items, base) {
  const got = new Map(); // post index → item
  const free = new Set(items);
  const take = (test, limit = Infinity) => {
    const options = [];
    posts.forEach((p, i) => {
      if (got.has(i)) return;
      for (const it of free) if (test(p, it)) options.push([gap(p.publish_on, it.publish_on) + (p.kind === it.kind ? 0 : 0.5), i, it]);
    });
    for (const [far, i, it] of options.sort((a, b) => a[0] - b[0])) if (far <= limit && !got.has(i) && free.has(it)) got.set(i, it), free.delete(it);
  };
  const last = Object.fromEntries(base.map((b) => [b.id, b.f]));
  const same = (p, it, f) => last[it.id]?.[f] === hash(valueOf(p, f));
  take((p, it) => same(p, it, "title") && same(p, it, "publish_on"));
  take((p, it) => same(p, it, "title"), 60);
  take((p, it) => plain(p.title) && plain(p.title) === plain(it.title), 60);
  take((p, it) => p.creative_brief.length > 40 && plain(p.creative_brief) === plain(it.creative_brief), 60);
  posts.forEach((p, i) => {
    if (got.has(i)) return;
    const slot = (x) => x.publish_on === p.publish_on && x.kind === p.kind;
    const there = [...free].filter((it) => slot(it) && same(p, it, "creative_brief"));
    if (there.length === 1 && posts.filter((x, j) => !got.has(j) && slot(x)).length === 1) got.set(i, there[0]), free.delete(there[0]);
  });
  return { got, left: [...free] };
}

/**
 * What a brand's tab would change on the calendar.
 *   posts  tabPosts() · items  the brand's calendar posts (from last month on, with `task`)
 *   base   [{ id, f }] — each post as the sheet had it at the last sync. Only what changed in the sheet since
 *          then counts, so something fixed on the calendar itself isn't turned back.
 * → { changes: [{ key, type: add | edit | remove, … }], same: [{ id, f }], undated: [idea…] }
 *   `first` on an edit: this post was never synced, so the calendar may well be the newer of the two.
 *   `key` says exactly what was reviewed: if the sheet changes again before it's applied, it no longer matches.
 */
export function diffBrand({ posts, items, base = [], today }) {
  const from = `${today.slice(0, 7)}-01`;
  const live = posts.filter((p) => !p.publish_on || p.publish_on >= from);
  const { got, left } = pair(live, items, base);
  const last = Object.fromEntries(base.map((b) => [b.id, b.f]));
  const changes = [];
  const same = [];
  const undated = [];
  live.forEach((p, i) => {
    const f = hashes(p);
    const it = got.get(i);
    if (!it) {
      if (!p.publish_on) return void undated.push(p.title);
      // Never on the calendar and its day has passed: nothing to plan any more
      if (p.publish_on < today) return;
      return void changes.push({ key: hash(`add ${JSON.stringify(f)}`), type: "add", post: { ...p, kind: p.kind || "post" }, f });
    }
    const was = last[it.id];
    const fields = it.status === "posted" ? [] : FIELDS.filter((k) => {
      if (!(k in f)) return false;
      if (k === "publish_on" && p.publish_on < today) return false; // a post can't move to a day that's gone
      const now = valueOf(p, k);
      if (now === valueOf(it, k)) return false;
      if (was?.[k]) return was[k] !== f[k];
      return now !== ""; // first sync: a blank cell doesn't wipe what the calendar has
    });
    if (!fields.length) return void same.push({ id: it.id, f });
    changes.push({ key: hash(`edit ${it.id} ${fields.map((k) => k + f[k]).join()}`), type: "edit", id: it.id, item: it, post: p, fields, f, first: !was });
  });
  // Gone from the sheet: only posts that came from it, that are still ahead and not posted
  for (const it of left)
    if (last[it.id] && it.publish_on >= today && it.status !== "posted" && !posts.some((p) => plain(p.title) === plain(it.title)))
      changes.push({ key: hash(`remove ${it.id}`), type: "remove", id: it.id, item: it, tasked: Boolean(it.task_id) });
  return { changes, same, undated };
}

/** The calendar row after an edit: only the changed fields. Sheet columns are merged into the ones it already has. */
export function patchOf(change) {
  const { item, post, fields } = change;
  const patch = {};
  for (const k of fields) if (k !== "extra") patch[k] = post[k];
  if (fields.includes("extra") || fields.includes("refs")) {
    let extra = [...(item.extra || [])];
    if (fields.includes("refs")) extra = extra.filter((x) => !isRef(x.label)); // they're in refs now
    if (fields.includes("extra")) {
      const now = new Map(post.extra.map((x) => [plain(x.label), x]));
      extra = extra.filter((x) => now.has(plain(x.label)) || OWN.test(squash(x.label)) || isRef(x.label)).map((x) => (now.has(plain(x.label)) ? { ...x, value: now.get(plain(x.label)).value } : x));
      const have = new Set(extra.map((x) => plain(x.label)));
      extra.push(...post.extra.filter((x) => !have.has(plain(x.label))));
    }
    patch.extra = extra;
  }
  return patch;
}

/** The first day calendar posts are needed from, to find a row whose post moved. */
export const poolFrom = (today) => addDays(`${today.slice(0, 7)}-01`, -45);
