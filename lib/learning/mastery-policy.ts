/** The approved report snapshot stores its own cutoff. Changing school
 * configuration must never recalculate a previous official report. */
export type SchoolMasteryPolicy = {
  school_id: string;
  school_name: string;
  configured: boolean;
  progressing_at: number;
  revision: number;
  preset: "legacy" | "kns" | "custom";
  can_configure: boolean;
};
export type MasteryPreset = "kns" | "custom";
export function validMasteryCutoff(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 99;
}
export function readSchoolMasteryPolicy(data: unknown, schoolId: string): SchoolMasteryPolicy {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("School grading policy unavailable.");
  const p = data as Record<string, unknown>;
  if (p.school_id !== schoolId || typeof p.school_name !== "string" || typeof p.configured !== "boolean"
    || !validMasteryCutoff(p.progressing_at) || typeof p.revision !== "number" || !Number.isInteger(p.revision)
    || typeof p.can_configure !== "boolean"
    || (p.configured ? (p.revision < 1 || (p.preset !== "kns" && p.preset !== "custom") || (p.preset === "kns" && p.progressing_at !== 50))
      : (p.revision !== 0 || p.preset !== "legacy" || p.progressing_at !== 60))) throw new Error("School grading policy could not be verified.");
  return p as SchoolMasteryPolicy;
}
export function masteryPolicySummary(cutoff: number): string {
  return `Incomplete below ${cutoff}% · Progressing ${cutoff}% to below 100% · Complete exactly 100%`;
}
