export type CbtWindow = {
  availability: "scheduled" | "open" | "closed";
  opensAt: string | null;
  closesAt: string | null;
  feedback: unknown | null;
};

function timestamp(value: string | null) {
  return value ? Date.parse(value) : NaN;
}

/** The server's closed state always wins. Local timing only removes expired
 * cards promptly while the learner remains on the dashboard. */
export function isCbtExpired(item: CbtWindow, now: number) {
  const deadline = timestamp(item.closesAt);
  return item.availability === "closed" || (Number.isFinite(deadline) && deadline <= now);
}

export function partitionLearnerCbts<T extends CbtWindow>(items: readonly T[], now: number) {
  const active: T[] = [];
  const completed: T[] = [];
  for (const item of items) {
    if (item.feedback !== null) completed.push(item);
    else if (!isCbtExpired(item, now)) active.push(item);
  }
  return { active, completed };
}

/** Recheck at the next known schedule boundary, at least once a minute.
 * The lower bound avoids tight loops with sub-second deadlines. */
export function nextCbtRefreshDelay(items: readonly CbtWindow[], now: number) {
  let delay = 60_000;
  for (const item of items) {
    if (item.availability === "closed") continue;
    for (const value of [item.opensAt, item.closesAt]) {
      const time = timestamp(value);
      if (Number.isFinite(time) && time > now) delay = Math.min(delay, time - now);
    }
  }
  return Math.max(25, delay);
}
