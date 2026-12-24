import { parentProofBody, uuid, verifiedParentBridgeScope } from "@/lib/integrations/verified-parent-bridge";

type Fee = { id: string; total: number; paid: number; outstanding: number };
const money = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return Response.json(null, { status: 401, headers });
  const receiptId = new URL(request.url).searchParams.get("receipt");
  if (receiptId !== null && !uuid(receiptId)) return Response.json(null, { status: 404, headers });
  const scope = await verifiedParentBridgeScope(authorization);
  if (scope.status !== 200) return Response.json(null, { status: scope.status, headers });
  const links = scope.proof.learners.filter(link => receiptId === null || link.id === receiptId);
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
        ...parentProofBody(scope.proof, links),
        ...(receiptId !== null ? { receipt: true } : {}),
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
