import assert from "node:assert/strict";
import { canStartIndependentTeacherWorkspace, INDEPENDENT_TEACHER_PILOT_LIMITS } from "../lib/auth/independent-teacher-policy";

const eligible = { entryRole: "teacher", memberships: [], emailVerified: true };
assert.equal(canStartIndependentTeacherWorkspace(eligible), true);
assert.equal(canStartIndependentTeacherWorkspace({ ...eligible, emailVerified: false }), false);
for (const entryRole of ["owner", "learner", "parent", null, undefined]) {
  assert.equal(canStartIndependentTeacherWorkspace({ ...eligible, entryRole }), false);
}
for (const member_role of ["teacher", "owner", "admin", "leader", "student"]) {
  assert.equal(canStartIndependentTeacherWorkspace({ ...eligible, memberships: [{ member_role }] }), false);
}
assert.deepEqual(INDEPENDENT_TEACHER_PILOT_LIMITS, { hqls: 5, assessment: 2 });
console.log("Independent teacher eligibility policy checks passed.");
