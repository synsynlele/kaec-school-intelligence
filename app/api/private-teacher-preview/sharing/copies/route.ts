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
  return { ok: true, owner: data.user.id, db: createClient(config.url, config.serviceKey, { auth }) } as const;
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const isUuid = (value: unknown): value is string => typeof value === "string" && uuid.test(value);

export async function GET(request: Request) {
  const ctx = await context(request);
  if (!ctx.ok) return ctx.response;
  const query = new URL(request.url).searchParams;
  const direction = query.get("direction");
  if (direction !== "sent" && direction !== "received") return reply(400);
  const beforeAt = query.get("beforeAt");
  const beforeId = query.get("beforeId");
  if ((beforeAt !== null || beforeId !== null) &&
      (!isUuid(beforeId) || !beforeAt || beforeAt.length > 40 || !/^\d{4}-\d{2}-\d{2}T/.test(beforeAt) ||
       !Number.isFinite(Date.parse(beforeAt)))) return reply(400);
  const { data, error } = await ctx.db.rpc("ksi_list_private_copies", {
    p_actor: ctx.owner, p_sent: direction === "sent", p_before_at: beforeAt, p_before_id: beforeId,
  });
  if (error || !Array.isArray(data)) return reply(503);
  return reply(200, { copies: data.slice(0, 20), hasMore: data.length > 20 });
}

export async function POST(request: Request) {
  const ctx = await context(request);
  if (!ctx.ok) return ctx.response;
  const raw = await request.text();
  if (raw.length > 512) return reply(413);
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return reply(400);
    body = parsed;
  } catch { return reply(400); }
  if (!isUuid(body.draftId) || !isUuid(body.recipientId) || body.confirm !== true) return reply(400);
  const { data, error } = await ctx.db.rpc("ksi_share_private_copy", {
    p_actor: ctx.owner, p_draft: body.draftId, p_recipient: body.recipientId,
  });
  return error ? reply(503) : data ? reply(201, { id: data }) : reply(409);
}

export async function DELETE(request: Request) {
  const ctx = await context(request);
  if (!ctx.ok) return ctx.response;
  const id = new URL(request.url).searchParams.get("id");
  if (!isUuid(id)) return reply(400);
  const { data, error } = await ctx.db.rpc("ksi_revoke_private_copy", { p_actor: ctx.owner, p_copy: id });
  return error ? reply(503) : data ? reply(200, { revoked: true }) : reply(404);
}
