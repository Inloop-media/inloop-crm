// Which pages the browser may keep for a few minutes, and which of those kept copies have gone out of date.
//
// Going back to a page shows its kept copy straight away. That is only right while nothing on it has changed, so
// LiveRefresh notes every "something changed" ping here: when you return to a page that got one, the kept copy is
// shown at once and reloaded quietly. Only pages whose changes send pings are listed; every other page keeps the
// 30 seconds set in next.config.mjs. Each page below exports the same time as `unstable_dynamicStaleTime`.
const KEEP = 300e3;
const KEPT = ["/", "/tasks", "/calendar", "/sheet", "/requirements", "/leads", "/brands"];

const loadedAt = new Map(); // "/tasks?view=x" → when its kept copy was loaded
const outdated = new Set();

const bare = (url) => url.split("?")[0];
export const isKept = (url) => KEPT.includes(bare(url));
const fresh = (url) => Date.now() - (loadedAt.get(url) || 0) < KEEP;

/** The page is being loaded now (opened, or fetched ahead when the mouse rests on its link). */
export function noteLoad(url) {
  if (!isKept(url) || fresh(url)) return;
  loadedAt.set(url, Date.now());
  outdated.delete(url);
}

/** Something changed: `hits(path)` says whether a page shows it. */
export function noteChange(hits) {
  for (const url of loadedAt.keys()) if (hits(bare(url))) outdated.add(url);
}

/** Opening a page: true when the copy on screen is an old one that needs a quiet reload. */
export function openedOld(url) {
  const old = fresh(url) && outdated.has(url);
  noteLoad(url);
  return old;
}

/** The current page was reloaded, which also makes the browser drop every other kept page. */
export function noteReload(url) {
  loadedAt.clear();
  outdated.clear();
  noteLoad(url);
}
