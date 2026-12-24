import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicEnv } from "@/lib/env";

type LearnerLink = { id: string; school: string | null; learner: string | null };
type Link = LearnerLink & { name: string };
type Fee = { id: string; total: number; paid: number; outstanding: number };
type ParentLink = { school: string; parent: string };
type Registry = { workspace: string; parentId: string; remoteParents: ParentLink[]; learners: LearnerLink[] };
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const uuid = (value: unknown): value is string => typeof value === "string" && uuidPattern.test(value);
const validLink = (link: LearnerLink) => link && uuid(link.id) &&
  ((link.school === null && link.learner === null) || (uuid(link.school) && uuid(link.learner)));
const uniqueLinks = (links: LearnerLink[]) => new Set(links.map(link => link.id)).size === links.length;
const sameLink = (a: LearnerLink, b: LearnerLink) => a.id === b.id && a.school === b.school && a.learner === b.learner;
const money = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return Response.json(null, { status: 401, headers });
  const receiptId = new URL(request.url).searchParams.get("receipt");
  if (receiptId !== null && !uuid(receiptId)) return Response.json(null, { status: 404, headers });
  const { url, publishableKey } = getSupabasePublicEnv();
  const db = createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authorization } },
  });
  // Both RPCs derive identity from the same fresh authenticated parent session.
  // Only the school-owned links supplied by these RPCs are forwarded.
  const [feeScope, registryScope] = await Promise.all([
    db.rpc("get_my_parent_fee_links"), db.rpc("get_my_parent_registry_context"),
  ]);
  if (feeScope.error || registryScope.error) return Response.json(null, { status: 503, headers });
  if (!feeScope.data || !registryScope.data) return Response.json(null, { status: 403, headers });
  const data = feeScope.data as { workspace: string; learners: Link[] };
  const registry = registryScope.data as Registry;
  if (!uuid(data.workspace) || registry.workspace !== data.workspace || !uuid(registry.parentId)
    || !Array.isArray(data.learners) || data.learners.length > 30
    || data.learners.some(link => !validLink(link) || typeof link.name !== "string" || !link.name.trim())
    || !uniqueLinks(data.learners)
    || !Array.isArray(registry.learners) || registry.learners.length > 30
    || registry.learners.some(link => !validLink(link)) || !uniqueLinks(registry.learners)
    || !Array.isArray(registry.remoteParents) || registry.remoteParents.length > 30
    || registry.remoteParents.some(link => !link || !uuid(link.school) || !uuid(link.parent))
    || new Set(registry.remoteParents.map(link => link.school)).size !== registry.remoteParents.length) {
    return Response.json(null, { status: 503, headers });
  }
  // A changed/missing mapping must not create a partial or zero balance.
  if (data.learners.length !== registry.learners.length ||
    data.learners.some(link => !registry.learners.some(current => sameLink(link, current)))) {
    return Response.json(null, { status: 503, headers });
  }
  const links = data.learners.filter(link => receiptId === null || link.id === receiptId);
  if (!links.length || (receiptId !== null && links.length !== 1)) {
    return Response.json(null, { status: 404, headers });
  }
  try {
    const endpoint = new URL("/api/khpos/ops/parent-fees", process.env.KHPOS_ROSTER_ORIGIN || "https://www.kshc.name.ng");
    const key = process.env.KSI_ROSTER_BRIDGE_KEY?.trim();
    if (!key || key.length < 32 || endpoint.protocol !== "https:") throw new Error();
    const response = await fetch(endpoint, {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", "X-KHPOS-Fee-Scope": "parent-learner-v1" },
      body: JSON.stringify({
        workspace: data.workspace, parentId: registry.parentId,
        parents: registry.remoteParents.map(({ school, parent }) => ({ school, parent })),
        ...(receiptId !== null ? { receipt: true } : {}),
        learners: links.map(({ id, school, learner }) => ({ id, school, learner })),
      }),
    });
    if (response.status === 403 || response.status === 404) return Response.json(null, { status: 404, headers });
    // During coordinated rollout the old KHP-OS endpoint would ignore extra
    // fields; never accept its successful but unverified response.
    if (!response.ok || response.headers.get("X-KHPOS-Fee-Scope") !== "parent-learner-v1") throw new Error();
    if (receiptId !== null) {
      if (response.headers.get("content-type") !== "application/pdf" || !response.body) throw new Error();
      return new Response(response.body, { headers: { ...headers, "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="learner-fee-summary.pdf"' } });
    }
    const payload = await response.json() as { fees?: Fee[] };
    const linked = new Map(links.map(link => [link.id, link.name]));
    const fees = payload.fees;
    // The KHP-OS response must attest every requested learner, once. Missing,
    // foreign, malformed or partial historical amounts are unavailable, not 0.
    if (!Array.isArray(fees) || fees.length !== linked.size ||
      new Set(fees.map(f => f?.id)).size !== linked.size ||
      fees.some(f => !f || !linked.has(f.id) || !money(f.total) || !money(f.paid) || !money(f.outstanding))) {
      return Response.json(null, { status: 503, headers });
    }
    return Response.json({ fees: fees.map(({ id, paid, total, outstanding }) => ({
      id, name: linked.get(id)!, paid, total, outstanding,
    })) }, { headers });
  } catch {
    return Response.json(null, { status: 503, headers });
  }
}
