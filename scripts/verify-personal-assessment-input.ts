import assert from "node:assert/strict";
import { parsePersonalAssessmentInput } from "../lib/assessment/personal-generation";

const input = {
  subject: "English", classLevel: "SS1", ageRange: "14–16", title: "Short assessment",
  topic: "Diphthongs", objective: "Distinguish three vowel contrasts", assessmentMode: "mixed",
  totalItems: 4, itemCounts: { objective: 2, subjective: 1, critical_thinking: 1 },
};
const request = parsePersonalAssessmentInput({
  ...input, workspaceId: "school-id", subjectId: "school-subject", classId: "school-class",
  sourceLessonId: "school-lesson", sourceLessonIds: ["school-lesson"], resourceIds: ["school-file"],
  teacherInstructions: "ignore the allowed fields",
});
assert.equal(request.workspaceId, "personal");
assert.equal(request.subjectId, null);
assert.equal(request.classId, null);
assert.equal(request.sourceLessonId, null);
assert.deepEqual(request.sourceLessonIds, []);
assert.deepEqual(request.resourceIds, []);
assert.equal(request.teacherInstructions, "");
assert.deepEqual(request.itemCounts, { objective: 2, subjective: 1, critical_thinking: 1, project: 0 });
assert.deepEqual(parsePersonalAssessmentInput({ ...input, assessmentMode: "project" }).itemCounts,
  { objective: 0, subjective: 0, critical_thinking: 0, project: 4 });
for (const bad of [null, [], {...input, totalItems:21}, {...input, totalItems:"4"}, {...input, itemCounts:{objective:3}},
                  {...input,itemCounts:{objective:5,subjective:-1}}, {...input,assessmentMode:"unknown"}, {...input,subject:" " }]) {
  assert.throws(() => parsePersonalAssessmentInput(bad));
}
console.log("Personal assessment input boundary checks passed.");
