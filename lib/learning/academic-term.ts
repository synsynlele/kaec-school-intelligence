/** Term is a human-selected school reporting scope, not a calendar guess. */
export const academicTerms = ["First Term", "Second Term", "Third Term"] as const;
export type AcademicTerm = (typeof academicTerms)[number];
export function isAcademicTerm(value: unknown): value is AcademicTerm {
  return typeof value === "string" && (academicTerms as readonly string[]).includes(value);
}
export function reportingScope(className: string, session: string, term: string, period: string) {
  return [className, session, term, period === "midterm" ? "Mid-Term" : "Terminal"].join(" · ");
}
