// Work activity: names, ratings and sums. Plain functions, safe on the server and in the browser.
// An item is [kind, name, seconds]: ["app", "Photoshop", 3600] or ["site", "canva.com", 900].

export const RATINGS = [
  { value: 1, label: "Productive", tone: "#34d399" },
  { value: 0, label: "Neutral", tone: "#8b8b94" },
  { value: -1, label: "Unproductive", tone: "#f43f5e" },
];
export const ratingOf = (v) => RATINGS.find((r) => r.value === v) || RATINGS[1];

export const AWAY_REASONS = ["On a shoot", "Client meeting", "Work away from the computer", "On leave"];
const LEAST = 60;
export const UNKNOWN_SITE = "Browser (website not known)";

// Mac and Windows call the same app different things
const SAME = {
  chrome: "Google Chrome", "google chrome": "Google Chrome", msedge: "Microsoft Edge", "microsoft edge": "Microsoft Edge", firefox: "Firefox", safari: "Safari",
  brave: "Brave", "brave browser": "Brave", opera: "Opera", vivaldi: "Vivaldi", arc: "Arc", chromium: "Chromium",
  photoshop: "Photoshop", illustrator: "Illustrator", indesign: "InDesign", afterfx: "After Effects", "after effects": "After Effects", "premiere pro": "Premiere Pro",
  lightroom: "Lightroom", "lightroom classic": "Lightroom", "media encoder": "Media Encoder", acrobat: "Acrobat", "acrobat reader": "Acrobat",
  code: "VS Code", "visual studio code": "VS Code", cursor: "Cursor", windowsterminal: "Terminal", terminal: "Terminal", iterm2: "Terminal", powershell: "Terminal", cmd: "Terminal",
  winword: "Word", "microsoft word": "Word", excel: "Excel", "microsoft excel": "Excel", powerpnt: "PowerPoint", "microsoft powerpoint": "PowerPoint",
  "zoom.us": "Zoom", zoom: "Zoom", "ms-teams": "Microsoft Teams", teams: "Microsoft Teams", "microsoft teams": "Microsoft Teams", slack: "Slack",
  whatsapp: "WhatsApp", "whatsapp.root": "WhatsApp", explorer: "Files", finder: "Files", resolve: "DaVinci Resolve", "davinci resolve": "DaVinci Resolve", capcut: "CapCut", figma: "Figma", canva: "Canva",
  notepad: "Notes", notes: "Notes", telegram: "Telegram", spotify: "Spotify", steam: "Steam", steamwebhelper: "Steam",
};
export const BROWSERS = ["Google Chrome", "Microsoft Edge", "Firefox", "Safari", "Brave", "Opera", "Vivaldi", "Arc", "Chromium"];
// The lock screen and screen saver are not work and not an app
const NOT_APPS = ["loginwindow", "lockapp", "logonui", "screensaverengine", "unknown", ""];

/** "Adobe Photoshop 2026" and "Photoshop.exe" → "Photoshop". "" for things that aren't an app. */
export function cleanApp(raw) {
  const s = String(raw || "").replace(/[\u0000-\u001f\u200e\u200f]/g, "").replace(/^.*[\\/]/, "").replace(/\.(exe|app)$/i, "").replace(/^adobe\s+/i, "").replace(/\s+(cc\s*)?20\d\d$/i, "").trim().slice(0, 60);
  if (NOT_APPS.includes(s.toLowerCase())) return "";
  return SAME[s.toLowerCase()] || s;
}

/** Just the website's name: "www.Canva.com" → "canva.com". "" when it isn't a website (new tab, a file). */
export function cleanSite(raw) {
  const s = String(raw || "").trim().toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "");
  if (s === "localhost" || /^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return "localhost";
  return s.length <= 100 && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : "";
}

/**
 * What the sender posted → the day's items, longest first. Time in a browser is shown as the websites open in it;
 * what's left over (no extension, a private window) stays as "Browser (website not known)".
 * Anything under a minute that day loses its name: a tab that only flashed by on the way to another isn't news.
 */
export function tidyItems(apps, sites) {
  const add = (map, name, s) => name && s > 0 && map.set(name, (map.get(name) || 0) + s);
  const list = (v) => (Array.isArray(v) ? v.slice(0, 3000) : []).filter(Array.isArray).map(([n, s]) => [n, Number(s)]).filter(([, s]) => Number.isFinite(s) && s > 0);
  const byApp = new Map();
  const bySite = new Map();
  for (const [n, s] of list(apps)) add(byApp, cleanApp(n), s);
  for (const [n, s] of list(sites)) add(bySite, cleanSite(n), s);
  const inBrowsers = BROWSERS.reduce((n, b) => n + (byApp.get(b) || 0), 0);
  const onSites = [...bySite.values()].reduce((n, s) => n + s, 0);
  for (const b of BROWSERS) byApp.delete(b);
  // Two browser windows side by side can't add up to more than the time spent in browsers
  const fit = onSites > inBrowsers ? inBrowsers / onSites : 1;
  add(byApp, UNKNOWN_SITE, inBrowsers - onSites * fit);
  return [...[...byApp].map(([n, s]) => ["app", n, Math.round(s)]), ...[...bySite].map(([n, s]) => ["site", n, Math.round(s * fit)])]
    .filter(([, , s]) => s >= LEAST)
    .sort((a, b) => b[2] - a[2])
    .slice(0, 200);
}

/* ------------------------------ ratings ------------------------------ */

// Where everything starts. An admin's choice on the Apps page always wins over these.
const START = {
  all: {
    1: ["Word", "Excel", "PowerPoint", "Slack", "Zoom", "Microsoft Teams", "Notion", "inloophub.com", "inloopmedia.com", "docs.google.com", "drive.google.com", "calendar.google.com", "meet.google.com", "mail.google.com", "notion.so", "slack.com"],
    "-1": ["Steam", "netflix.com", "primevideo.com", "hotstar.com", "jiohotstar.com", "sonyliv.com", "zee5.com"],
  },
  design: { 1: ["Photoshop", "Illustrator", "InDesign", "Lightroom", "Figma", "Canva", "figma.com", "canva.com", "behance.net", "pinterest.com", "freepik.com", "dribbble.com", "fonts.google.com"] },
  video: { 1: ["Premiere Pro", "After Effects", "Media Encoder", "DaVinci Resolve", "CapCut", "Photoshop", "capcut.com", "frame.io", "artlist.io", "epidemicsound.com"] },
  production: { 1: ["Premiere Pro", "Lightroom", "Photoshop", "DaVinci Resolve", "Media Encoder"] },
  performance: { 1: ["adsmanager.facebook.com", "business.facebook.com", "ads.google.com", "analytics.google.com", "tagmanager.google.com", "search.google.com", "lookerstudio.google.com", "facebook.com", "instagram.com"] },
  social: { 1: ["Canva", "canva.com", "instagram.com", "facebook.com", "linkedin.com", "business.facebook.com", "pinterest.com"] },
  development: { 1: ["VS Code", "Cursor", "Terminal", "Xcode", "Android Studio", "Postman", "github.com", "vercel.com", "supabase.com", "stackoverflow.com", "localhost", "developer.mozilla.org", "shopify.com"] },
  strategy: { 1: ["chatgpt.com", "claude.ai", "gemini.google.com", "pinterest.com", "instagram.com", "Canva", "canva.com"] },
  sales: { 1: ["linkedin.com", "WhatsApp", "web.whatsapp.com"] },
};
const START_MAP = Object.fromEntries(Object.entries(START).map(([k, v]) => [k, new Map([...(v[1] || []).map((n) => [n.toLowerCase(), 1]), ...(v["-1"] || []).map((n) => [n.toLowerCase(), -1])])]));

const isSiteName = (n) => n.includes(".") || n === "localhost";
/** What a kind of team ("design", or "all") starts with: [{ kind, name }] */
export const startList = (team) => Object.values(START[team] || {}).flat().map((name) => ({ kind: isSiteName(name) ? "site" : "app", name }));

/** What an admin typed → { kind, name }, the way computers report it. "https://www.canva.com/x" → canva.com, "photoshop" → Photoshop. Null: not usable. */
export function readName(raw) {
  const s = String(raw || "").trim();
  const host = /\s/.test(s) ? "" : cleanSite(s.replace(/^https?:\/\//i, "").replace(/[/?#].*$/, ""));
  if (host && !/\.(exe|app)$/i.test(s)) return { kind: "site", name: host };
  const name = cleanApp(s);
  // Time in a browser is counted by website, so the browser itself can't be rated
  return name && !BROWSERS.includes(name) ? { kind: "app", name } : null;
}

/** "docs.google.com" → itself, then "google.com": a rule for a website covers its sub-sites. */
function namesFor(kind, name) {
  const n = name.toLowerCase();
  if (kind !== "site") return [n];
  const parts = n.split(".");
  if (parts.length === 1) return [n]; // localhost
  return parts.slice(0, -1).map((_, i) => parts.slice(i).join("."));
}

/** (kind, name) → 1 / 0 / -1 for someone in these groups ([{ id, kind }]). In two groups, the kinder one counts. */
export function rater(rules, groups) {
  const saved = new Map((rules || []).map((r) => [`${r.team}|${r.kind}|${r.name}`, r.rating]));
  const best = (list) => (list.length ? Math.max(...list) : null);
  return (kind, name) => {
    for (const n of namesFor(kind, name)) {
      const pick = (team) => saved.get(`${team}|${kind}|${n}`);
      const own = best((groups || []).map((g) => pick(g.id)).filter((v) => v != null));
      const hit = own ?? pick("all") ?? best((groups || []).map((g) => START_MAP[g.kind]?.get(n)).filter((v) => v != null)) ?? START_MAP.all.get(n);
      if (hit != null) return hit;
    }
    return 0;
  };
}

/** Adds up day rows: seconds of each rating, idle, and every app or website with its own rating. */
export function addUp(rows, rate) {
  const items = new Map();
  let active = 0;
  let total = 0;
  for (const r of rows) {
    active += r.active_s;
    total += r.total_s;
    for (const [kind, name, s] of r.items || []) {
      const key = `${kind}|${name}`;
      const it = items.get(key) || items.set(key, { kind, name, s: 0, rating: rate(kind, name) }).get(key);
      it.s += s;
    }
  }
  const list = [...items.values()].sort((a, b) => b.s - a.s);
  const sum = (v) => list.filter((i) => i.rating === v).reduce((n, i) => n + i.s, 0);
  const productive = Math.min(sum(1), active);
  const unproductive = Math.min(sum(-1), active - productive);
  // Whatever has no name ("Other": under a minute each) is neutral, so the parts always add up to the active time
  return { active, total, idle: Math.max(0, total - active), productive, unproductive, neutral: active - productive - unproductive, items: list, other: Math.max(0, active - list.reduce((n, i) => n + i.s, 0)) };
}

/** 5400 → "1h 30m" */
export function hm(s) {
  const m = Math.round((s || 0) / 60);
  if (!m) return s > 0 ? "<1m" : "0m";
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;
}

/* ------------------------------ clock in and out ------------------------------ */

const IST = 330 * 60 * 1000;
export const istDay = (t = Date.now()) => new Date(t + IST).toISOString().slice(0, 10);
export const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Someone who forgets to clock out is clocked out after this long, so an evening at home isn't counted. */
export const MOST_HOURS = 10;
/** When a stretch ended, or will end by itself (ms). */
export const shiftEnd = (s) => (s.out_at ? Date.parse(s.out_at) : Date.parse(s.in_at) + MOST_HOURS * 3600e3);

/**
 * The stretches a computer should send now: every clock-in of a day that has something new. A day is saved as a whole,
 * so all its stretches go together. Never anything from before the person agreed. have: { day: updated_at } for this computer.
 */
export function periodsFor({ shifts, agreedAt, have = {}, now = Date.now() }) {
  const days = new Map();
  for (const s of shifts) days.set(s.day, [...(days.get(s.day) || []), s]);
  const out = [];
  for (const [day, list] of [...days].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (have[day] && Date.parse(have[day]) >= Math.max(...list.map(shiftEnd))) continue; // that day is finished
    for (const s of [...list].sort((a, b) => Date.parse(a.in_at) - Date.parse(b.in_at))) {
      const start = Math.max(Date.parse(s.in_at), Date.parse(agreedAt));
      const end = Math.min(now, shiftEnd(s));
      if (end - start >= 60e3) out.push({ day, start: new Date(start).toISOString(), end: new Date(end).toISOString() });
    }
  }
  return out;
}
