import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicEnv } from "@/lib/env";

export const runtime = "nodejs";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const valid = (value: unknown): value is string => typeof value === "string" && uuid.test(value);
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: Request) {
  const key = process.env.KSI_PARENT_FEEDBACK_BRIDGE_KEY?.trim();
  const admin = process.env.KSI_SUPABASE_ADMIN_KEY?.trim();
  if (!key || key.length < 32 || !admin) return json({ error: "Feedback bridge unavailable." }, 503);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + key);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return json({ error: "Feedback bridge unavailable." }, 403);
  }
  try {
    const raw = await request.text();
    if (raw.length > 14000) return json({ error: "Request too large." }, 413);
    const { action, workspace, school, campus, ids, feedback, reply } = JSON.parse(raw);
    if (!valid(workspace) || !valid(school) || !valid(campus)) return json({ error: "Invalid pairing." }, 400);
    const { url } = getSupabasePublicEnv();
    const db = createClient(url, admin, { auth: { persistSession: false, autoRefreshToken: false } });
    const scope = { p_workspace: workspace, p_school: school, p_campus: campus };
    if (action === "export") {
      const { data, error } = await db.rpc("parent_feedback_bridge_export", scope);
      return error ? json({ error: "Feedback export unavailable." }, error.code === "42501" ? 403 : 503) : json({ rows: data });
    }
    if (action === "ack" && Array.isArray(ids) && ids.length >= 1 && ids.length <= 25 && ids.every(valid)) {
      const { data, error } = await db.rpc("parent_feedback_bridge_acknowledge", { ...scope, p_ids: ids });
      return error ? json({ error: "Feedback receipt unavailable." }, error.code === "42501" ? 403 : 503) : json({ acknowledged: data });
    }
    if (action === "reply" && valid(feedback) && typeof reply === "string" && reply.trim().length >= 2 && reply.trim().length <= 2000) {
      const { data, error } = await db.rpc("parent_feedback_bridge_reply", { ...scope, p_feedback: feedback, p_body: reply.trim() });
      return error ? json({ error: "Feedback reply unavailable." }, error.code === "42501" ? 403 : error.code === "22023" ? 409 : 503) : json(data);
    }
    return json({ error: "Invalid feedback action." }, 400);
  } catch {
    return json({ error: "Feedback bridge request failed." }, 400);
  }
}
