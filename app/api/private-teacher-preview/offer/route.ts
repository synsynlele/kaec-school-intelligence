import { createClient } from "@supabase/supabase-js";
import { getPrivateTeacherPreviewConfig } from "@/lib/auth/private-teacher-preview-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function response(status: number, offer: unknown = null) {
  return Response.json({ offer }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const config = getPrivateTeacherPreviewConfig();
  if (!config || process.env.KSI_PRIVATE_TEACHER_SHOW_TEST_PLAN !== "true") return response(404);
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return response(401);
  const auth = { persistSession: false, autoRefreshToken: false };
  const user = createClient(config.url, config.publishableKey, { auth, global: { headers: { Authorization: "Bearer " + token } } });
  const { data, error } = await user.auth.getUser(token);
  if (error || !data.user?.email_confirmed_at) return response(401);
  const entitlement = await user.from("ksi_personal_entitlements").select("enabled").eq("user_id", data.user.id).maybeSingle();
  if (entitlement.error) return response(503);
  if (!entitlement.data?.enabled) return response(403);
  const db = createClient(config.url, config.serviceKey, { auth });
  const plan = await db.from("ksi_private_plan_draft").select("amount_kobo,lesson_limit,assessment_limit").eq("singleton", true).maybeSingle();
  if (plan.error) return response(503);
  if (!plan.data) return response(200);
  const { amount_kobo, lesson_limit, assessment_limit } = plan.data;
  return response(200, { amount_kobo, lesson_limit, assessment_limit, currency: "NGN", interval: "monthly" });
}
