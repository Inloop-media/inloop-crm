"use server";

import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/auth";
import { db } from "@/lib/supabase/server";
import { canUseBots } from "@/lib/permissions";
import { BOT_BUCKET, BOT_PREFIX, MIGRATION, PROPOSAL_MIGRATION } from "@/lib/bots";
import { DOC_KINDS } from "@/lib/constants";
import { safeFileName } from "@/lib/fileName";

const MAX = 50 * 1024 * 1024;
const fail = (error) => ({ ok: false, error: String(error?.message || error).slice(0, 300) });

/** A signed upload link for one file (the browser sends it straight to storage). CRL takes PDFs; the proposal bot any document or image. */
export async function botUploadUrl(name, size, bot = "crl") {
  const me = await requireMember();
  if (!canUseBots(me)) return fail("Only admin and the tech heads use bots.");
  if (bot !== "proposal" && !/\.pdf$/i.test(String(name || ""))) return fail("Upload the PDF.");
  if (!(size > 0) || size > MAX) return fail("Each file must be under 50 MB.");
  const safe = safeFileName(name);
  const folder = bot === "proposal" ? "proposal/in" : "crl";
  const { data, error } = await db().storage.from(BOT_BUCKET).createSignedUploadUrl(`${BOT_PREFIX}${folder}/${Date.now()}-${safe}`);
  if (error) return fail(error);
  return { ok: true, path: data.path, token: data.token };
}

/** Queue a CRL run: { name, identity, content } (paths from botUploadUrl). The Mac worker picks it up. */
export async function startCrl(input) {
  const me = await requireMember();
  if (!canUseBots(me)) return fail("Only admin and the tech heads use bots.");
  const name = String(input?.name || "").trim().slice(0, 80);
  if (!name) return fail("Write the brand name.");
  const ok = (p) => typeof p === "string" && p.startsWith(`${BOT_PREFIX}crl/`);
  if (!ok(input.identity) || !ok(input.content)) return fail("Upload both PDFs first.");
  const { data, error } = await db()
    .from("bot_runs")
    .insert({ bot: "crl", name, identity_path: input.identity, content_path: input.content, created_by: me.id })
    .select("id")
    .single();
  if (error) return fail(/bot_runs/.test(error.message) ? MIGRATION : error);
  revalidatePath("/bots");
  return { ok: true, id: data.id };
}

/** Run a failed (or stuck) CRL again with the same PDFs. */
export async function retryBotRun(id) {
  const me = await requireMember();
  if (!canUseBots(me)) return fail("Only admin and the tech heads use bots.");
  const { error } = await db()
    .from("bot_runs")
    .update({ status: "queued", progress: "", error: null, result_url: null, finished_at: null })
    .eq("id", id)
    .in("status", ["failed", "queued"]);
  if (error) return fail(error);
  revalidatePath("/bots");
  revalidatePath("/bots/proposal");
  return { ok: true };
}

/** Remove a run from the list (and its two PDFs). The published CRL site stays live. */
export async function deleteBotRun(id) {
  const me = await requireMember();
  if (!canUseBots(me)) return fail("Only admin and the tech heads use bots.");
  const { data: run } = await db().from("bot_runs").select("*").eq("id", id).maybeSingle();
  if (!run) return fail("Not found.");
  if (run.status === "running") return fail("It's running right now — wait for it to finish.");
  const paths = [run.identity_path, run.content_path, ...(run.input?.docs || []).map((d) => d.path), ...(run.files || []).map((f) => f.path)].filter(Boolean);
  if (paths.length) await db().storage.from(BOT_BUCKET).remove(paths).catch(() => {});
  await db().from("bot_runs").delete().eq("id", run.id);
  revalidatePath("/bots");
  revalidatePath("/bots/proposal");
  return { ok: true };
}

// ── Proposal bot on its own ──────────────────────────────────────────────────────────────────────

const clip = (v, n) => String(v || "").trim().slice(0, n);
const KINDS = DOC_KINDS.map((k) => k.id);

/**
 * Queue a proposal deck, not linked to any lead: { brand, client, service, budget, location, brief, details,
 * commercials, crl_url, docs: [{ kind, name, path }] } (paths from botUploadUrl(…, "proposal")).
 */
export async function startProposal(input) {
  const me = await requireMember();
  if (!canUseBots(me)) return fail("Only admin and the tech heads use bots.");
  const brand = clip(input?.brand, 80);
  if (!brand) return fail("Write the brand name.");
  const brief = clip(input?.brief, 8000);
  if (!brief) return fail("Write the brief — what the client wants.");
  const commercials = clip(input?.commercials, 4000);
  if (!commercials) return fail("Write the commercials.");
  const crl = clip(input?.crl_url, 500);
  if (crl && !/^https?:\/\/\S+$/.test(crl)) return fail("The CRL link should start with https://");
  const docs = (Array.isArray(input?.docs) ? input.docs : [])
    .filter((d) => KINDS.includes(d?.kind) && typeof d.path === "string" && d.path.startsWith(`${BOT_PREFIX}proposal/in/`))
    .slice(0, 40)
    .map((d) => ({ kind: d.kind, name: clip(d.name, 160) || "file", path: d.path }));
  const data = {
    brand,
    client: clip(input?.client, 120),
    service: clip(input?.service, 300),
    budget: clip(input?.budget, 120),
    location: clip(input?.location, 120),
    brief,
    details: clip(input?.details, 8000),
    commercials,
    crl_url: crl,
    docs,
  };
  const { data: row, error } = await db().from("bot_runs").insert({ bot: "proposal", name: brand, input: data, created_by: me.id }).select("id").single();
  if (error) return fail(/bot_runs|input|check constraint|violates/.test(error.message) ? PROPOSAL_MIGRATION : error);
  revalidatePath("/bots/proposal");
  return { ok: true, id: row.id };
}

/** "Ask for changes" on a finished deck: the bot edits the last version with this feedback (v2, v3…). */
export async function reviseProposal(id, feedback) {
  const me = await requireMember();
  if (!canUseBots(me)) return fail("Only admin and the tech heads use bots.");
  const text = clip(feedback, 4000);
  if (!text) return fail("Write what should change.");
  const { data: run } = await db().from("bot_runs").select("id, bot, status, revision").eq("id", id).maybeSingle();
  if (!run || run.bot !== "proposal") return fail("Not found.");
  if (run.status !== "done") return fail("Wait for the deck to finish first.");
  const { error } = await db()
    .from("bot_runs")
    .update({ status: "queued", feedback: text, revision: (run.revision || 1) + 1, progress: "", error: null, finished_at: null })
    .eq("id", id)
    .eq("status", "done");
  if (error) return fail(error);
  revalidatePath("/bots/proposal");
  return { ok: true };
}
