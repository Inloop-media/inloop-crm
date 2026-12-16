import { timingSafeEqual } from "node:crypto";
import { workerAuthorised } from "@/lib/worker-auth";
import { lockReport, lockTime, todayIST } from "@/lib/dailyReport";

const yesterdayIST = () => todayIST(Date.now() - 864e5);

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; the Mac worker sends its worker secret. */
function authorised(request) {
  if (workerAuthorised(request)) return true;
  const expected = process.env.CRON_SECRET || "";
  const given = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  return expected.length >= 16 && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

/** Just after 12 AM IST: save (lock) the report of the day that ended, with everything up to midnight. Again = same. */
export async function GET(request) {
  if (!authorised(request)) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const day = yesterdayIST();
  if (Date.now() < lockTime(day)) return Response.json({ ok: false, error: "The day hasn't ended yet in India." });
  try {
    const r = await lockReport(day);
    return Response.json({ ok: true, day, people: r.people.length });
  } catch (e) {
    return Response.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
