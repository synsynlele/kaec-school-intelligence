import { generatePersonalAssessment, parsePersonalAssessmentInput } from "@/lib/assessment/personal-generation";
import { generatePersonalHqls, personalHqlsInput } from "@/lib/hqls/personal-generation";
import { runPersonalGeneration } from "./personal-generation-orchestrator";

type ServerDependencies = {
  // Supabase Auth getUser verifies the token with the Auth service.
  auth: { getUser(token: string): PromiseLike<{
    data: { user: { id: string; email_confirmed_at?: string } | null };
    error: unknown;
  }> };
  // Supply a server-only service client, never a browser client.
  rpc(name: "ksi_reserve_personal_generation" | "ksi_save_personal_generation",
      args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

const reservationStatuses = ["reserved", "duplicate", "closed", "ineligible", "user_limit", "pilot_limit", "invalid"] as const;

const defaultEngines = { generatePersonalAssessment, generatePersonalHqls };

/** Draft integration, deliberately not registered as an HTTP route. */
export function generateForPrivateWorkspace(token: string, payload: unknown, server: ServerDependencies, engines = defaultEngines) {
  return runPersonalGeneration(payload, {
    getVerifiedIdentity: async () => {
      if (!token) return null;
      const { data, error } = await server.auth.getUser(token);
      return !error && data.user
        ? { userId: data.user.id, emailVerified: Boolean(data.user.email_confirmed_at) }
        : null;
    },
    reserve: async (userId, kind, requestId) => {
      const { data, error } = await server.rpc("ksi_reserve_personal_generation", {
        p_user: userId, p_kind: kind, p_request_id: requestId,
      });
      const status = reservationStatuses.find((candidate) => candidate === data);
      if (error || !status) throw new Error("Private generation reservation failed.");
      return status;
    },
    prepare: (kind, input) => {
      if (kind === "hqls") {
        const prepared = personalHqlsInput(input);
        return async () => {
          const result = await engines.generatePersonalHqls(prepared);
          return { title: prepared.topic, content: result };
        };
      }
      const prepared = parsePersonalAssessmentInput(input);
      return async () => {
        const result = await engines.generatePersonalAssessment(prepared);
        return { title: prepared.title, content: result };
      };
    },
    save: async ({ userId, kind, requestId, title, content }) => {
      const { data, error } = await server.rpc("ksi_save_personal_generation", {
        p_user: userId, p_kind: kind, p_request_id: requestId, p_title: title, p_content: content,
      });
      if (error || typeof data !== "string" || !data) throw new Error("Private draft save failed.");
      return data;
    },
  });
}
