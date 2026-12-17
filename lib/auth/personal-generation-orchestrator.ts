import type { IndependentGenerationKind } from "./independent-teacher-policy";

type Reservation = "reserved" | "duplicate" | "closed" | "ineligible" | "user_limit" | "pilot_limit" | "invalid";
type Draft = { title: string; content: Record<string, unknown> };
type VerifiedIdentity = { userId: string; emailVerified: boolean };
type GenerationDependencies = {
  // Implement with server-side identity verification, never client-supplied claims.
  getVerifiedIdentity(): Promise<VerifiedIdentity | null>;
  // The database checks pilot status and entitlement in the reservation transaction.
  reserve(userId: string, kind: IndependentGenerationKind, requestId: string): Promise<Reservation>;
  // Validate and strip extraneous fields synchronously before spending quota.
  prepare(kind: IndependentGenerationKind, input: unknown): () => Promise<Draft>;
  save(draft: Draft & { userId: string; kind: IndependentGenerationKind; requestId: string }): Promise<string>;
};

type GenerationResult =
  | { status: "saved"; resourceId: string }
  | { status: Exclude<Reservation, "reserved"> | "unauthenticated" | "unavailable" };

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

/** Internal draft only; no route is registered by this module. */
export async function runPersonalGeneration(
  request: unknown,
  deps: GenerationDependencies,
): Promise<GenerationResult> {
  try {
    const identity = await deps.getVerifiedIdentity();
    if (!identity?.emailVerified || !uuid.test(identity.userId)) return { status: "unauthenticated" };
    if (typeof request !== "object" || !request || Array.isArray(request)) return { status: "invalid" };
    const { kind, requestId, input } = request as Record<string, unknown>;
    if ((kind !== "hqls" && kind !== "assessment") || typeof requestId !== "string" || !uuid.test(requestId)) {
      return { status: "invalid" };
    }
    let generate: () => Promise<Draft>;
    try {
      generate = deps.prepare(kind, input);
    } catch {
      return { status: "invalid" };
    }
    const userId = identity.userId;
    const reservation = await deps.reserve(userId, kind, requestId);
    if (reservation !== "reserved") {
      switch (reservation) {
        case "duplicate": case "closed": case "ineligible": case "user_limit": case "pilot_limit": case "invalid":
          return { status: reservation };
        default: return { status: "unavailable" };
      }
    }
    const result = await generate();
    const title = result.title.trim();
    if (!title || title.length > 300 || !result.content || typeof result.content !== "object" || Array.isArray(result.content)) {
      return { status: "unavailable" };
    }
    // Select fields explicitly; never spread generated data over trusted ownership.
    const resourceId = await deps.save({ userId, kind, requestId, title, content: result.content });
    return { status: "saved", resourceId };
  } catch {
    // A backend or provider error is not permission to replay a reserved call.
    return { status: "unavailable" };
  }
}
