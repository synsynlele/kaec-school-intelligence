/** Personal access never grants institutional membership or authority. */
export type IndependentTeacherAccount = {
  entryRole: unknown;
  memberships: ReadonlyArray<{ member_role: string }>;
  emailVerified: boolean;
};

export function canStartIndependentTeacherWorkspace(account: IndependentTeacherAccount): boolean {
  return account.emailVerified &&
    account.entryRole === "teacher" &&
    account.memberships.length === 0;
}

/** Initial pilot limits; enforce atomically on the server before generation. */
export const INDEPENDENT_TEACHER_PILOT_LIMITS = Object.freeze({
  hqls: 5,
  assessment: 2,
});

export type IndependentGenerationKind = keyof typeof INDEPENDENT_TEACHER_PILOT_LIMITS;
