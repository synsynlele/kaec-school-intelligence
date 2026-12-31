import { timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";

// Retain a harmless endpoint for stale cron registrations. All imports are manual.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const expected = Buffer.from("Bearer " + secret);
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return Response.json({ automaticSync: false, message: "Automatic sync is disabled. Import manually." },
    { headers: { "Cache-Control": "no-store" } });
}
