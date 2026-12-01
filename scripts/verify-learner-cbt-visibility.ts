import assert from "node:assert/strict";
import { partitionLearnerCbts, nextCbtRefreshDelay, isCbtExpired, type CbtWindow } from "../lib/learning/cbt-visibility";
const now = Date.parse("2026-12-01T11:00:00Z");
const time = (offset: number) => new Date(now + offset).toISOString();
const item = (id: string, overrides: Partial<CbtWindow> = {}) => ({
  id, availability: "open" as const, opensAt: null, closesAt: null, feedback: null, ...overrides,
});
const expired = item("expired", { closesAt: time(-1) });
const exact = item("exact", { closesAt: time(0) });
const closed = item("closed", { availability: "closed" });
const scheduled = item("scheduled", { availability: "scheduled", opensAt: time(2_000), closesAt: time(10_000) });
const open = item("open", { closesAt: time(5_000) });
const noDeadline = item("noDeadline");
const done = item("done", { feedback: { earned: 3 }, closesAt: time(-100) });
const doneOpen = item("doneOpen", { feedback: { earned: 2 }, closesAt: time(10_000) });
const data = [expired, exact, closed, scheduled, open, noDeadline, done, doneOpen];
assert.deepEqual(partitionLearnerCbts(data, now).active.map(x => x.id), ["scheduled", "open", "noDeadline"]);
assert.deepEqual(partitionLearnerCbts(data, now).completed.map(x => x.id), ["done", "doneOpen"]);
assert(isCbtExpired(exact, now));
assert(!isCbtExpired(open, now));
assert(isCbtExpired(open, now + 5_000));
assert.equal(nextCbtRefreshDelay(data, now), 2_000);
assert.equal(nextCbtRefreshDelay([noDeadline], now), 60_000);
assert.equal(nextCbtRefreshDelay([item("soon", { closesAt: time(1) })], now), 25);
assert.deepEqual(partitionLearnerCbts([item("restarted")], now).active.map(x => x.id), ["restarted"]);
console.log("Learner CBT visibility checks passed: scheduled, deadline boundary, completed history, no-deadline and restart.");
