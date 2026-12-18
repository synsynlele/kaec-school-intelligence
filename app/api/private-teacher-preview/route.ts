import { createClient } from "@supabase/supabase-js";
import { generateForPrivateWorkspace } from "@/lib/auth/private-workspace-generation";
import { getPrivateTeacherPreviewConfig } from "@/lib/auth/private-teacher-preview-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function requestContext(request: Request) {
  const config = getPrivateTeacherPreviewConfig(process.env, true);
  if (!config) return { ok: false, response: json({ status: "closed" }, 404) } as const;
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return { ok: false, response: json({ status: "unauthenticated" }, 401) } as const;
  const userClient = createClient(config.url, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + token } },
  });
  return { ok: true, config, token, userClient } as const;
}

export async function GET(request: Request) {
  const ctx = requestContext(request);
  if (!ctx.ok) return ctx.response;
  const { data, error } = await ctx.userClient.auth.getUser(ctx.token);
  if (error || !data.user?.email_confirmed_at) return json({ status: "unauthenticated" }, 401);
  if (ctx.config.hostedUserId && data.user.id !== ctx.config.hostedUserId) return json({ status: "ineligible" }, 403);
  const entitlement = await ctx.userClient.from("ksi_personal_entitlements").select("enabled").eq("user_id", data.user.id).maybeSingle();
  if (entitlement.error) return json({ status: "unavailable" }, 503);
  if (!entitlement.data?.enabled) return json({ status: "ineligible" }, 403);
  const draftId = new URL(request.url).searchParams.get("draft");
  if (draftId !== null) {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(draftId)) return json({ status: "invalid" }, 400);
    const { data: draft, error: lookupError } = await ctx.userClient.from("ksi_personal_resources")
      .select("id,title,kind,content").eq("user_id", data.user.id).eq("id", draftId).maybeSingle();
    if (lookupError) return json({ status: "unavailable" }, 503);
    if (!draft) return json({ status: "not_found" }, 404);
    const content = draft.kind === "hqls" ? draft.content?.lesson : draft.content?.assessment;
    return json({ status: "ready", draft: { id: draft.id, title: draft.title, kind: draft.kind, content } });
  }
  const drafts = await ctx.userClient.from("ksi_personal_resources").select("id,title,kind").order("created_at", { ascending: false }).limit(50);
  if (drafts.error) return json({ status: "unavailable" }, 503);
  return json({ status: "ready", drafts: drafts.data });
}

export async function POST(request: Request) {
  const ctx = requestContext(request);
  if (!ctx.ok) return ctx.response;
  if (ctx.config.hostedUserId) {
    const { data, error } = await ctx.userClient.auth.getUser(ctx.token);
    if (error || !data.user?.email_confirmed_at) return json({ status: "unauthenticated" }, 401);
    if (data.user.id !== ctx.config.hostedUserId) return json({ status: "ineligible" }, 403);
    if (process.env.KSI_HOSTED_TEACHER_PILOT_GENERATION !== "true" || !process.env.OPENAI_API_KEY?.trim()) {
      return json({ status: "closed" }, 503);
    }
  }
  const raw = await request.text();
  if (raw.length > 4096) return json({ status: "invalid" }, 413);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return json({ status: "invalid" }, 400); }
  const service = createClient(ctx.config.url, ctx.config.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const result = await generateForPrivateWorkspace(ctx.token, body, {
    auth: ctx.userClient.auth,
    rpc: (name, args) => service.rpc(name, args),
  });
  if (result.status !== "saved") return json(result);
  const draft = await ctx.userClient.from("ksi_personal_resources").select("id,title,kind").eq("id", result.resourceId).maybeSingle();
  // A failed readback must not turn into a second generation on retry.
  if (draft.error || !draft.data) return json({ status: "unavailable" }, 503);
  return json({ status: "saved", draft: draft.data });
}
