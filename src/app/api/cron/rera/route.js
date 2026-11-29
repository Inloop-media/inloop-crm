import { timingSafeEqual } from "node:crypto";
import { workerAuthorised } from "@/lib/worker-auth";
import { newReraRun, scanRera } from "@/lib/rera";

// The UP register is one big, slow page (~1 minute) — give the check room
export const maxDuration = 300;

function authorised(request) {
  if (workerAuthorised(request)) return true;
  const expected = process.env.CRON_SECRET || "";
  const given = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  return expected.length >= 16 && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

/** Twice a week: new RERA projects in Noida, Ghaziabad, Gurugram and Faridabad. */
export async function GET(request) {
  if (!authorised(request)) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const run = await newReraRun(null, true);
  if (!run.ok) return Response.json(run);
  return Response.json({ ok: true, ...(await scanRera(run.id)) });
}
