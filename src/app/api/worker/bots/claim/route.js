import { db } from "@/lib/supabase/server";
import { BOT_BUCKET } from "@/lib/bots";
import { unauthorised, workerAuthorised } from "@/lib/worker-auth";

const BOTS = ["crl", "proposal"];
const now = () => new Date().toISOString();

/**
 * The Mac worker asks for the next standalone bot run (Bots tab — not the lead jobs):
 * POST { worker, bots: ["crl", "proposal"] } → { run: null } or
 *   crl:      { run: { id, bot, name, attempts }, files: { identity, content } }
 *   proposal: { run, lead, proposal, docs } — the same shape as a lead proposal job, so the same deck bot runs
 * with short-lived download links for the uploaded files.
 */
export async function POST(request) {
  if (!workerAuthorised(request)) return unauthorised();
  const body = await request.json().catch(() => ({}));
  const worker = String(body.worker || "worker").slice(0, 60);
  // Older workers don't send "proposal", so they never get one
  const bots = (Array.isArray(body.bots) ? body.bots : ["crl"]).filter((b) => BOTS.includes(b));
  if (!bots.length) return Response.json({ ok: true, run: null });

  const { data, error } = await db().rpc("claim_bot_run", { p_worker: worker, p_bots: bots });
  // Before migration 038 there's simply nothing to do
  if (error) return Response.json({ ok: true, run: null, note: error.message });
  const run = Array.isArray(data) ? data[0] : data;
  if (!run) return Response.json({ ok: true, run: null });
  const head = { id: run.id, bot: run.bot, name: run.name, attempts: run.attempts };

  if (run.bot === "proposal") {
    const input = run.input || {};
    const docs = input.docs || [];
    let urls = [];
    if (docs.length) {
      const { data: signed, error: e } = await db().storage.from(BOT_BUCKET).createSignedUrls(docs.map((d) => d.path), 3600);
      if (e || (signed || []).some((x) => !x.signedUrl)) {
        await db().from("bot_runs").update({ status: "failed", error: "Some uploaded files couldn't be read — make it again with the files.", finished_at: now() }).eq("id", run.id);
        return Response.json({ ok: true, run: null });
      }
      urls = signed.map((x) => x.signedUrl);
    }
    return Response.json({
      ok: true,
      run: head,
      lead: {
        code: `BOT-${run.id.slice(0, 6).toUpperCase()}`,
        brand: input.brand || run.name,
        client: input.client || "",
        service: input.service || "",
        budget: input.budget || "",
        location: input.location || "",
        brief: input.brief || "",
        details: input.details || "",
      },
      proposal: { commercials: input.commercials || "", crl_url: input.crl_url || "", strategist: "", feedback: run.feedback || "", revision: run.revision || 1 },
      docs: docs.map((d, i) => ({ kind: d.kind, name: d.name, url: urls[i], is_file: true })),
    });
  }

  const { data: signed, error: e } = await db().storage.from(BOT_BUCKET).createSignedUrls([run.identity_path, run.content_path], 3600);
  if (e || !signed?.[0]?.signedUrl || !signed?.[1]?.signedUrl) {
    await db().from("bot_runs").update({ status: "failed", error: "The uploaded PDFs couldn't be read — upload them again.", finished_at: now() }).eq("id", run.id);
    return Response.json({ ok: true, run: null });
  }
  return Response.json({
    ok: true,
    run: head,
    files: { identity: signed[0].signedUrl, content: signed[1].signedUrl },
  });
}
