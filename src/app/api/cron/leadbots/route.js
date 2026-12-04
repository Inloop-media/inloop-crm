import { timingSafeEqual } from "node:crypto";
import { leadBotsCron, syncBotRuns } from "@/lib/leadBots";

// Lead bots (LinkedIn, Reddit).
//   GET  — Vercel Cron (Bearer CRON_SECRET), a few times a day: start the scheduled searches and collect results.
//   POST — Apify, when one of our runs ends: collect its results now. It only reads our own running searches
//          back from Apify, so it needs no secret.
export const maxDuration = 120;

function authorised(request) {
  const expected = process.env.CRON_SECRET || "";
  const given = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  return expected.length >= 16 && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export async function GET(request) {
  if (!authorised(request)) return new Response("Unauthorized", { status: 401 });
  return Response.json({ ok: true, ...(await leadBotsCron()) });
}

export async function POST() {
  const r = await syncBotRuns().catch((e) => ({ error: String(e?.message || e) }));
  return Response.json({ ok: true, ...r });
}
