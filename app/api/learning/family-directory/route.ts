import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicEnv } from "@/lib/env";
export const runtime = "nodejs";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "private, no-store" };
export async function POST(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return Response.json({ error: "Sign in as a school administrator." }, { status: 401, headers });
  const raw = await request.text();
  if (raw.length > 30000) return Response.json({ error: "Request too large." }, { status: 413, headers });
  const input = await Promise.resolve().then(() => JSON.parse(raw)).catch(() => null);
  if (!input || typeof input.schoolId !== "string" || !uuid.test(input.schoolId) || !["list", "save"].includes(input.action))
    return Response.json({ error: "Choose a school and directory action." }, { status: 400, headers });
  const { url, publishableKey } = getSupabasePublicEnv();
  const staff = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authorization } } });
  const { data, error } = input.action === "list" ? await staff.rpc("get_family_directory", { school_id: input.schoolId })
    : await staff.rpc("save_family_directory_parent", { school_id: input.schoolId, p_input: input.parent });
  if (error) return Response.json({ error: error.message }, { status: /administrator access/i.test(error.message) ? 403 : 400, headers });
  return Response.json(data, { headers });
}
