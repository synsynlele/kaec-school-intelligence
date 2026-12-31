// These are setup checks, not guarantees of successful sign-in or academic readiness.
export function enrolmentReadiness(subjects: string[] | null | undefined, offered: ReadonlySet<string>) {
  if (!subjects?.length) return "Missing";
  return subjects.every(id => offered.has(id)) ? "Current" : "Review";
}

export function learnerLoginReadiness(
  learnerIds: string[], accounts: { student_id: string; active: boolean; password_change_pending?: boolean }[],
) {
  const eligible = new Set(learnerIds);
  const registered = new Set<string>();
  const activated = new Set<string>();
  const pending = new Set<string>();
  for (const account of accounts) {
    if (!eligible.has(account.student_id)) continue;
    registered.add(account.student_id);
    if (account.active && account.password_change_pending === false) activated.add(account.student_id);
    else if (account.password_change_pending === true) pending.add(account.student_id);
  }
  for (const id of activated) pending.delete(id);
  return {
    activated: activated.size,
    pending: pending.size,
    review: registered.size - activated.size - pending.size,
    noAccount: eligible.size - registered.size,
  };
}

export function familyLoginCoverage(
  learnerIds: string[], accounts: { status: string; learner_ids?: string[] }[],
) {
  const active = accounts.filter(account => account.status === "Active");
  if (active.some(account => !Array.isArray(account.learner_ids))) return null;
  const allowed = new Set(learnerIds);
  const covered = new Set(active.flatMap(account => account.learner_ids ?? []).filter(id => allowed.has(id)));
  return covered.size;
}
