import "server-only";
// Posting: once the client approves a content-calendar post, the Social Media team gets a "posting" task
// for it (due on the post's date). Whoever posts it marks it posted — from the task or from the calendar.
import { db } from "@/lib/supabase/server";
import { listGroups } from "@/lib/leads";
import { teamLeadIdsOf } from "@/lib/groups";
import { logTask, notifyTask, TASK_FIELDS } from "@/lib/tasks";
import { platformList, platformLabel } from "@/lib/constants";

const POSTABLE = ["post", "carousel", "story", "reel", "video"];
const IST_DAY = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });

/** Who posts: the Social Media group's team lead, else its first active member. */
export async function posterFor() {
  const groups = (await listGroups()).filter((g) => g.kind === "social");
  for (const g of groups) {
    const active = g.members.filter((m) => m.active);
    const lead = active.find((m) => teamLeadIdsOf(g).includes(m.id));
    if (lead || active[0]) return lead || active[0];
  }
  return null;
}

const postDay = (item) => IST_DAY.format(new Date(`${item.publish_on}T00:00:00Z`));

/** A posting task's title, brief and due time, all from its calendar post (so they follow the post when it changes). */
function postingFields(item) {
  const platforms = platformList(item.platform).map(platformLabel).join(", ") || "Instagram";
  const brief = [
    `Post on ${platforms} — ${postDay(item)}.`,
    item.caption ? `Caption:\n${item.caption}` : item.caption_direction ? `Caption direction:\n${item.caption_direction}` : "",
    item.cta_objective ? `CTA: ${item.cta_objective}` : "",
    "The final files are on this task — download them, post, then press “Mark as posted”.",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { title: `Post: ${item.title || "content"}`.slice(0, 160), brief, due_at: new Date(`${item.publish_on}T19:00:00+05:30`).toISOString() };
}

/**
 * A calendar post changed (new date, caption…) after its posting task was made: bring the posting task in step.
 * Posting tasks already done are left alone. The poster is told when the date moved.
 */
export async function syncPosting(item, actor, dateMoved) {
  const { data: tasks } = await db().from("tasks").select(TASK_FIELDS).eq("post_item_id", item.id).neq("status", "done");
  for (const task of tasks || []) {
    const next = postingFields(item);
    const changes = Object.fromEntries(Object.entries(next).filter(([k, v]) => (k === "due_at" ? new Date(task.due_at || 0).toISOString() !== v : (task[k] || "") !== v)));
    if (!Object.keys(changes).length) continue;
    if (changes.due_at) Object.assign(changes, { due_soon_notified_at: null, overdue_notified_at: null });
    const { error } = await db().from("tasks").update(changes).eq("id", task.id);
    if (error) continue;
    await logTask(task.id, actor.id, "edited", { fields: Object.keys(next).filter((k) => k in changes) });
    if (task.assignee_id && task.assignee_id !== actor.id)
      await notifyTask([task.assignee_id], { ...task, ...changes }, dateMoved ? "📅 Post date changed" : "✏️ Post details changed", dateMoved ? `Now goes out ${postDay(item)}` : "The caption or details changed — tap to read them.");
  }
}

/** The calendar post a design / video task was made for (if any). */
async function itemOfTask(taskId) {
  const { data } = await db().from("calendar_items").select("*").eq("task_id", taskId).maybeSingle();
  return data || null;
}

/**
 * A calendar post's task was just approved for good (client approved, or approved with no client step):
 * give the Social Media team a posting task for it. Quietly does nothing for non-calendar work, posts that
 * are already posted or already queued, or before migration 029.
 */
export async function queuePosting(task, actor) {
  const item = await itemOfTask(task.id);
  if (!item || !POSTABLE.includes(item.kind) || item.status === "posted") return null;
  const { data: existing, error: e1 } = await db().from("tasks").select("id").eq("post_item_id", item.id).limit(1);
  if (e1 || existing?.length) return null;
  const poster = await posterFor();
  if (!poster) return null;
  const day = postDay(item);
  const row = {
    brand_id: item.brand_id,
    ...postingFields(item),
    kind: "posting",
    assignee_id: poster.id,
    assigned_by: actor.id,
    priority: task.priority || "medium",
    post_item_id: item.id,
  };
  const { data: posting, error } = await db().from("tasks").insert(row).select(TASK_FIELDS).single();
  if (error) return null; // before migration 029
  await logTask(posting.id, actor.id, "created", { to: poster.name });
  if (poster.id !== actor.id) await notifyTask([poster.id], posting, "📣 Ready to post", `${task.brand?.name || "Client"} approved it · post on ${day}`);
  return posting;
}

/**
 * Everything needed to post a calendar post: its details, whether the client approved it, the final
 * files (the approved version of its design / video task, carousel slides in order), and who posted it.
 */
export async function postingKit(itemId) {
  const { data: item } = await db().from("calendar_items").select("*, task:tasks!calendar_items_task_id_fkey(id, status, revision, assignee:members!tasks_assignee_id_fkey(name))").eq("id", itemId).maybeSingle();
  if (!item) return null;
  const work = item.task;
  const approved = item.status === "posted" || work?.status === "done";
  let files = [];
  if (work) {
    const { data } = await db()
      .from("task_files")
      .select("*")
      .eq("task_id", work.id)
      .eq("role", "deliverable")
      .eq("revision", work.revision);
    files = (data || []).sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
    const paths = files.filter((f) => f.storage_path).map((f) => f.storage_path);
    let signed = {};
    if (paths.length) {
      const { data: s } = await db().storage.from("lead-docs").createSignedUrls(paths, 3600);
      signed = Object.fromEntries((s || []).filter((x) => x.signedUrl).map((x) => [x.path, x.signedUrl]));
    }
    files = files.map((f) => {
      const href = f.storage_path ? signed[f.storage_path] || "" : f.url;
      // A file uploaded to Google Drive: its name, a thumbnail Google makes, and a direct download link
      if (f.drive_file_id) {
        const id = encodeURIComponent(f.drive_file_id);
        return { id: f.id, name: f.name, link: false, drive: true, href: f.url, thumb: `https://drive.google.com/thumbnail?id=${id}&sz=w800`, download: `https://drive.google.com/uc?export=download&id=${id}` };
      }
      return { id: f.id, name: f.name, link: !f.storage_path, href, download: f.storage_path && href ? `${href}${href.includes("?") ? "&" : "?"}download=${encodeURIComponent(f.name || "file")}` : href };
    });
  }
  // The work's Drive folders (not the raw footage) — the posting team opens the final files there
  const { data: dirs } = work ? await db().from("task_folders").select("drive_id, path, note").eq("task_id", work.id).order("sort") : { data: [] };
  // After a revision only the newest "Revised" folder counts (it's listed first)
  const folders = (dirs || [])
    .filter((d) => !/ raw$/i.test(d.path) && !String(d.note || "").startsWith("Older revision"))
    .map((d) => ({ name: /^Revised( \d+)?$/.test(d.path.split(" / ").pop()) ? `${d.path.split(" / ").pop()} — latest` : d.path.split(" / ").pop() || "Drive folder", href: `https://drive.google.com/drive/folders/${d.drive_id}` }));
  const [{ data: posting }, poster] = await Promise.all([
    db().from("tasks").select("id, status, assignee:members!tasks_assignee_id_fkey(id, name)").eq("post_item_id", item.id).limit(1),
    item.posted_by ? db().from("members").select("name").eq("id", item.posted_by).maybeSingle() : { data: null },
  ]);
  // Why it was last taken back (shown to the Social Media team until it's posted again)
  let undo = null;
  if (posting?.[0] && item.status !== "posted") {
    const { data: ev } = await db().from("task_events").select("data, created_at, actor:members(name)").eq("task_id", posting[0].id).eq("type", "unposted").order("created_at", { ascending: false }).limit(1);
    if (ev?.[0]) undo = { reason: ev[0].data?.reason || "", by: ev[0].actor?.name || "", at: ev[0].created_at };
  }
  return {
    item: {
      id: item.id,
      brand_id: item.brand_id,
      title: item.title,
      kind: item.kind,
      publish_on: item.publish_on,
      platforms: platformList(item.platform).map(platformLabel),
      caption: item.caption || "",
      caption_direction: item.caption_direction || "",
      cta: item.cta_objective || "",
      notes: item.notes || "",
      status: item.status,
      posted_at: item.posted_at || null,
      post_url: item.post_url || "",
      posted_by: poster?.data?.name || "",
    },
    approved,
    folders,
    maker: work?.assignee?.name || "",
    files,
    posting: posting?.[0] || null,
    undo,
  };
}
