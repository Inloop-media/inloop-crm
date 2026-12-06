import { db } from "@/lib/supabase/server";
import { pushTo } from "@/lib/push";
import { pingLive } from "@/lib/live";
import { unauthorised, workerAuthorised } from "@/lib/worker-auth";
import { BOT_BUCKET, BOT_PREFIX } from "@/lib/bots";

/**
 * Updates from the Mac worker about one standalone bot run — POST { action, ... }:
 *   progress { message } · fail { error }
 *   upload   { name } → { path, token, url } to upload a finished file to (proposal decks)
 *   complete { url } for a CRL · { deck_url?, files: [{ path, name, size }] } for a proposal
 */
export async function POST(request, { params }) {
  if (!workerAuthorised(request)) return unauthorised();
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const { data: run } = await db().from("bot_runs").select("*").eq("id", id).maybeSingle();
  if (!run) return Response.json({ ok: false, error: "Run not found" }, { status: 404 });
  if (run.status !== "running") return Response.json({ ok: false, error: `Run is ${run.status}` }, { status: 409 });
  const now = new Date().toISOString();
  const what = run.bot === "proposal" ? "Proposal" : "CRL";
  const page = run.bot === "proposal" ? "/bots/proposal" : "/bots";
  const out = `${BOT_PREFIX}proposal/out/${run.id}/`;

  switch (body.action) {
    case "progress":
      await db().from("bot_runs").update({ progress: String(body.message || "").slice(0, 300), heartbeat_at: now }).eq("id", id);
      pingLive("bots");
      return Response.json({ ok: true });

    case "upload": {
      if (run.bot !== "proposal") return Response.json({ ok: false, error: "Only proposals upload files" }, { status: 400 });
      const safe = String(body.name || "file").replace(/[^\w.\-]+/g, "_").slice(0, 120);
      const { data, error } = await db().storage.from(BOT_BUCKET).createSignedUploadUrl(`${out}${Date.now()}-${safe}`);
      if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
      return Response.json({ ok: true, path: data.path, token: data.token, url: data.signedUrl });
    }

    case "complete": {
      if (run.bot === "proposal") {
        const files = (Array.isArray(body.files) ? body.files : [])
          .filter((f) => String(f?.path || "").startsWith(out))
          .map((f) => ({ path: f.path, name: String(f.name || "deck").slice(0, 160), size: Number(f.size) || 0 }));
        const deck = String(body.deck_url || "").trim();
        if (!files.length && !/^https?:\/\/\S+$/.test(deck)) return Response.json({ ok: false, error: "No deck" }, { status: 400 });
        await db()
          .from("bot_runs")
          .update({ status: "done", files, result_url: /^https?:\/\/\S+$/.test(deck) ? deck.slice(0, 500) : null, progress: "Done", finished_at: now })
          .eq("id", id);
        if (run.created_by) await pushTo([run.created_by], { title: `Proposal ready · ${run.name}`, body: `Version ${run.revision || 1} is ready to download`, url: page });
        pingLive("bots");
        return Response.json({ ok: true });
      }
      const url = String(body.url || "").trim();
      if (!/^https?:\/\/\S+$/.test(url)) return Response.json({ ok: false, error: "No link" }, { status: 400 });
      await db().from("bot_runs").update({ status: "done", result_url: url.slice(0, 500), progress: "Done", finished_at: now }).eq("id", id);
      if (run.created_by) await pushTo([run.created_by], { title: `CRL ready · ${run.name}`, body: url, url: "/bots" });
      pingLive("bots");
      return Response.json({ ok: true });
    }

    case "fail":
      await db().from("bot_runs").update({ status: "failed", error: String(body.error || "Failed").slice(0, 500), finished_at: now }).eq("id", id);
      if (run.created_by) await pushTo([run.created_by], { title: `${what} failed · ${run.name}`, body: String(body.error || "").slice(0, 120), url: page });
      pingLive("bots");
      return Response.json({ ok: true });

    default:
      return Response.json({ ok: false, error: "Unknown action" }, { status: 400 });
  }
}
