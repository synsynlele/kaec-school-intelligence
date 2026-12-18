import { createClient } from "@supabase/supabase-js";
import { getPrivateTeacherPreviewConfig } from "@/lib/auth/private-teacher-preview-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function reply(status: number, body: Record<string, unknown> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function context(request: Request) {
  const config = getPrivateTeacherPreviewConfig();
  if (!config) return { ok: false, response: reply(404) } as const;
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return { ok: false, response: reply(401) } as const;
  const auth = { persistSession: false, autoRefreshToken: false };
  const user = createClient(config.url, config.publishableKey, { auth, global: { headers: { Authorization: "Bearer " + token } } });
  const { data, error } = await user.auth.getUser(token);
  if (error || !data.user?.email_confirmed_at) return { ok: false, response: reply(401) } as const;
  const { data: entitlement, error: lookupError } = await user.from("ksi_personal_entitlements")
    .select("enabled").eq("user_id", data.user.id).maybeSingle();
  if (lookupError) return { ok: false, response: reply(503) } as const;
  if (!entitlement?.enabled) return { ok: false, response: reply(403) } as const;
  return { ok: true, user, owner: data.user.id, db: createClient(config.url, config.serviceKey, { auth }) } as const;
}

const fields = "id,title,kind,body";
export async function GET(request: Request) {
  const ctx = await context(request);
  if (!ctx.ok) return ctx.response;
  const { data, error } = await ctx.user.from("ksi_private_share_drafts").select(fields)
    .eq("user_id", ctx.owner).order("created_at", { ascending: false }).limit(20);
  return error ? reply(503) : reply(200, { drafts: data });
}

export async function POST(request: Request) {
  const ctx = await context(request);
  if (!ctx.ok) return ctx.response;
  const raw = await request.text();
  if (raw.length > 9000) return reply(413);
  let data: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return reply(400);
    data = parsed;
  } catch { return reply(400); }
  const title = typeof data.title === "string" ? data.title.trim() : "";
  const body = typeof data.body === "string" ? data.body.trim() : "";
  if (!title || title.length > 160 || !body || body.length > 6000 || data.confirm !== true ||
      (data.kind !== "lesson" && data.kind !== "assessment" && data.kind !== "activity")) return reply(400);
  const result = await ctx.db.from("ksi_private_share_drafts")
    .insert({ user_id: ctx.owner, title, kind: data.kind, body }).select(fields).single();
  return result.error ? reply(503) : reply(201, { draft: result.data });
}
