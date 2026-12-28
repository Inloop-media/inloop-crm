import { getCurrentMember } from "@/lib/auth";
import { getCurrentClient } from "@/lib/clients";
import { driveFile, driveThumb } from "@/lib/drive";
import { canSeeBrands, canSeeCalendar, canSeeTask, canViewTask } from "@/lib/permissions";
import { db } from "@/lib/supabase/server";

// Big downloads take a while to pass through
export const maxDuration = 300;
// Bigger than this, the download opens on Google Drive instead of passing through us
const MAX_BYTES = 100 * 1024 * 1024;

const text = (msg, status) => new Response(msg, { status, headers: { "Cache-Control": "no-store" } });
const TASK = "id, status, revision, brand_id, assignee_id, assigned_by, for_task_id";

/** Can they open this task: their own work, or a post on the content calendar they can see. */
async function canOpen(me, task) {
  if (canSeeTask(me, task)) return true;
  if (!canSeeCalendar(me)) return false;
  const { count } = await db().from("calendar_items").select("id", { count: "exact", head: true }).eq("task_id", task.id);
  return canViewTask(me, task, count > 0);
}

/** The people who see the task, the ones waiting on it (raw footage), and the client once it's with them. */
async function allowed(file, task) {
  const me = await getCurrentMember();
  if (me) {
    if ((task.status === "done" && canSeeBrands(me)) || (await canOpen(me, task))) return true;
    // Production shooting for this task sees its brief's reference files
    if (file.role === "reference") {
      const { count } = await db().from("tasks").select("id", { count: "exact", head: true }).eq("for_task_id", task.id).eq("assignee_id", me.id);
      if (count) return true;
    }
    if (!task.for_task_id || file.role !== "deliverable") return false;
    const { data: parent } = await db().from("tasks").select(TASK).eq("id", task.for_task_id).maybeSingle();
    return Boolean(parent && (await canOpen(me, parent)));
  }
  const client = await getCurrentClient();
  return Boolean(client && client.brand.id === task.brand_id && ["sent_to_client", "done"].includes(task.status) && file.role === "deliverable" && file.revision === task.revision);
}

/** A task file kept on Google Drive: downloads it, or with ?thumb=1 its preview picture. */
export async function GET(request, { params }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return text("Not found", 404);
  const { data: file } = await db().from("task_files").select("*").eq("id", id).maybeSingle();
  if (!file?.drive_file_id) return text("Not found", 404);
  const { data: task } = await db().from("tasks").select(TASK).eq("id", file.task_id).maybeSingle();
  if (!task || !(await allowed(file, task))) return text("Not allowed", 403);

  try {
    if (new URL(request.url).searchParams.has("thumb")) {
      const pic = await driveThumb(file.drive_file_id);
      if (!pic) return text("No preview", 404);
      return new Response(pic.body, { headers: { "Content-Type": pic.type, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
    }
    if (Number(file.size) > MAX_BYTES) return Response.redirect(`https://drive.google.com/uc?export=download&id=${encodeURIComponent(file.drive_file_id)}`, 302);
    const res = await driveFile(file.drive_file_id);
    const plain = String(file.name || "file").replace(/[^\x20-\x7e]|["\\]/g, "_");
    const headers = {
      // Always saved, never opened as a page here
      "Content-Type": "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(file.name || "file").replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      "Cache-Control": "no-store",
    };
    const length = res.headers.get("content-length");
    if (length) headers["Content-Length"] = length;
    return new Response(res.body, { headers });
  } catch (err) {
    console.error("[files]", id, err.message);
    return text("Couldn't get this file from Google Drive. It may have been deleted there.", 502);
  }
}
