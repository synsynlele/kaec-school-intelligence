import { createClient } from "@supabase/supabase-js";
import { getPrivateTeacherPreviewConfig } from "@/lib/auth/private-teacher-preview-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(status: number, plan?: unknown) {
  return Response.json({ plan }, { status, headers: { "Cache-Control": "no-store" } });
}

async function admin(request: Request) {
  const config = getPrivateTeacherPreviewConfig();
  const operator = process.env.KSI_PRIVATE_TEACHER_BILLING_ADMIN_ID;
  if (!config || !operator) return null;
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return null;
  const auth = { persistSession: false, autoRefreshToken: false };
  const client = createClient(config.url, config.publishableKey, { auth });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user?.email_confirmed_at || data.user.id !== operator) return null;
  return createClient(config.url, config.serviceKey, { auth });
}

export async function GET(request: Request) {
  const db = await admin(request);
  if (!db) return reply(404);
  const { data, error } = await db.from("ksi_private_plan_draft").select("amount_kobo,lesson_limit,assessment_limit").eq("singleton", true).maybeSingle();
  return error ? reply(503) : reply(200, data);
}

export async function PUT(request: Request) {
  const db = await admin(request);
  if (!db) return reply(404);
  const raw = await request.text();
  if (raw.length > 512) return reply(413);
  let fields: unknown;
  try { fields = JSON.parse(raw); } catch { return reply(400); }
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return reply(400);
  const { amount_kobo, lesson_limit, assessment_limit } = fields as Record<string, unknown>;
  const whole = (value: unknown, max: number): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max;
  if (!whole(amount_kobo, 100000000) || !whole(lesson_limit, 1000) || !whole(assessment_limit, 1000)) return reply(400);
  const plan = { amount_kobo, lesson_limit, assessment_limit };
  const { error } = await db.from("ksi_private_plan_draft").upsert({ singleton: true, ...plan }, { onConflict: "singleton" });
  return error ? reply(503) : reply(200, plan);
}
