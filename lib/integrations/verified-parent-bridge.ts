import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicEnv } from "@/lib/env";

type LearnerLink = { id: string; school: string | null; learner: string | null };
export type ParentLearnerLink = LearnerLink & { name: string };
type ParentLink = { school: string; parent: string };
type Registry = { workspace: string; parentId: string; remoteParents: ParentLink[]; learners: LearnerLink[] };
type ParentBridgeProof = { workspace: string; parentId: string; parents: ParentLink[]; learners: ParentLearnerLink[] };
type ScopeResult = { status: 200; proof: ParentBridgeProof } | { status: 403 | 503 };
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const uuid = (value: unknown): value is string => typeof value === "string" && uuidPattern.test(value);
const validLink = (link: LearnerLink) => link && uuid(link.id) &&
  ((link.school === null && link.learner === null) || (uuid(link.school) && uuid(link.learner)));
const uniqueLinks = (links: LearnerLink[]) => new Set(links.map(link => link.id)).size === links.length;
const sameLink = (a: LearnerLink, b: LearnerLink) => a.id === b.id && a.school === b.school && a.learner === b.learner;

/** Both scoped RPCs derive identity from the same verified parent session.
 * Their exact learner tuples must agree. Never forward caller-supplied IDs. */
export async function verifiedParentBridgeScope(authorization: string): Promise<ScopeResult> {
  try {
    const { url, publishableKey } = getSupabasePublicEnv();
    const db = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authorization } },
    });
    const [feeScope, registryScope] = await Promise.all([
      db.rpc("get_my_parent_fee_links"), db.rpc("get_my_parent_registry_context"),
    ]);
    if (feeScope.error || registryScope.error) return { status: 503 };
    if (!feeScope.data || !registryScope.data) return { status: 403 };
    const data = feeScope.data as { workspace: string; learners: ParentLearnerLink[] };
    const registry = registryScope.data as Registry;
    if (!uuid(data.workspace) || registry.workspace !== data.workspace || !uuid(registry.parentId)
      || !Array.isArray(data.learners) || data.learners.length > 30
      || data.learners.some(link => !validLink(link) || typeof link.name !== "string" || !link.name.trim())
      || !uniqueLinks(data.learners)
      || !Array.isArray(registry.learners) || registry.learners.length > 30
      || registry.learners.some(link => !validLink(link)) || !uniqueLinks(registry.learners)
      || !Array.isArray(registry.remoteParents) || registry.remoteParents.length > 30
      || registry.remoteParents.some(link => !link || !uuid(link.school) || !uuid(link.parent))
      || new Set(registry.remoteParents.map(link => link.school)).size !== registry.remoteParents.length
      || data.learners.length !== registry.learners.length
      || data.learners.some(link => !registry.learners.some(current => sameLink(link, current)))) {
      return { status: 503 };
    }
    return { status: 200, proof: {
      workspace: data.workspace, parentId: registry.parentId,
      parents: registry.remoteParents.map(({ school, parent }) => ({ school, parent })),
      learners: data.learners,
    }};
  } catch {
    return { status: 503 };
  }
}

export function parentProofBody(proof: ParentBridgeProof, learners = proof.learners) {
  return {
    workspace: proof.workspace, parentId: proof.parentId, parents: proof.parents,
    learners: learners.map(({ id, school, learner }) => ({ id, school, learner })),
  };
}
