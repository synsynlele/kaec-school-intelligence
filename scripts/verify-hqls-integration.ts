import assert from "node:assert/strict";
import { HQLS_STAGES, HQLS_CURRENT_STAGES, hqlsStageDefinitions } from "../lib/domain/hqls";
import { HQLS_INTEGRATION_LESSON_JSON_SCHEMA, buildHqlsGenerationSystemInstruction, buildHqlsGenerationPrompt, buildHqlsRepairPrompt, buildStageRegenerationPrompt, parseGeneratedHqlsLesson, validateHqlsLesson, toLessonStageInputs, type HqlsStageContent } from "../lib/hqls/engine";
import { assertCompleteHqlsStages } from "../lib/data/lessons";
import { hqlsStageTimings } from "../lib/hqls/timing";
import { checkPromisedMaterials } from "../lib/hqls/materials";
import { learningLevelGuidance } from "../lib/domain/learning-level";
import { readFileSync } from "node:fs";
const context={workspaceId:"test",subject:"Mathematics",classLevel:"JSS 2",ageRange:"12–13",durationMinutes:90,topic:"Simple interest",objective:"Calculate interest on a loan and explain how the amount changes."};
const system=buildHqlsGenerationSystemInstruction(6);
assert(system.includes("5 Full Illumination → 6 Integration."));
assert(system.includes("one short, self-contained independent application"));
assert(system.includes("NON-NEGOTIABLE MATERIAL COMPLETENESS FOR ALL SIX STAGES"));
assert(!/Stage 7|Trial 2|seven stages|STAGES 6–7/i.test(system));
for(const [classLevel,ageRange] of [["Nursery 1","3–4"],["Primary 1","6–7"],["JSS 2","12–13"],["University 100 Level","18–22"]]){
 const prompt=buildHqlsGenerationPrompt({...context,classLevel,ageRange},[],true,6);
 assert(prompt.includes("six stages in exact order"));
 assert(!/Stage 7|Trial 2|seven stages|second attempt/i.test(prompt),classLevel+" contains conflicting old instructions");
 assert(!/seven HQLS stages|Trial 2|second attempt/i.test(learningLevelGuidance(classLevel,ageRange,6)));
}
assert.equal(HQLS_INTEGRATION_LESSON_JSON_SCHEMA.properties.stages.minItems,6);
assert.equal(HQLS_INTEGRATION_LESSON_JSON_SCHEMA.properties.stages.maxItems,6);
assert.deepEqual(HQLS_CURRENT_STAGES.map(s=>s.key),["awakening","exploration","micro_illumination","trial_first","full_illumination","integration"]);
assert.equal(HQLS_STAGES[5].key,"trial_second");
assert.deepEqual(hqlsStageTimings(90,6)?.map(s=>s.minutes),[5,8,4,13,45,15]);
for(let n=6;n<=240;n++){
 const timing=hqlsStageTimings(n,6)!;
 assert.equal(timing.length,6);
 assert.equal(timing.reduce((sum,s)=>sum+s.minutes,0),n);
 assert(timing.every(s=>s.minutes>0));
}
const fixture=HQLS_CURRENT_STAGES.map((definition):HqlsStageContent=>({
 stageNumber:definition.index,stageKey:definition.key,title:definition.title,purpose:definition.purpose,
 experience:"Consider this situation and say what you notice.",teacherPrompts:["What do you notice?"],learnerActions:["Explain your observation."],guideGuardrails:["Do not give the answer."],evidenceToNotice:["Each learner explains a choice."],productiveStruggle:"",teachingContent:"",respondsToFirstAttempt:"",reflectionPrompt:"",transferTask:"",
}));
fixture[2]={...fixture[2],experience:"Notice what changes when the borrowed amount changes.",teacherPrompts:[],learnerActions:[]};
fixture[3]={...fixture[3],experience:"Work in pairs. Each partner explains a choice; both agree on one shared answer. A shopkeeper borrows ₦2,000 and pays ₦2,200 after a year. Decide what extra money was paid and explain why.",learnerActions:["Each partner calculates the extra amount.","Agree on one shared explanation."],productiveStruggle:"Learners may confuse the amount borrowed and the extra money repaid."};
fixture[4]={...fixture[4],teachingContent:"Simple interest is the extra amount charged on a principal at a fixed rate for a specified time. Calculate I = P × R × T when the rate is expressed as a decimal and time is in years. At 10% for one year on ₦2,000, the interest is ₦200. At 5% for one year on ₦3,000, it is ₦150.",experience:"",teacherPrompts:[],learnerActions:[],guideGuardrails:[],evidenceToNotice:[]};
fixture[5]={...fixture[5],experience:"Ask each learner to solve independently: A borrower takes ₦3,000 at 5% for one year. Calculate the extra amount paid. Remind learners that they are becoming careful financial decision-makers.",teacherPrompts:["Show your own working."],learnerActions:["Independently calculate the interest and explain the difference from the original amount."],evidenceToNotice:["Look for ₦150 with correct use of the rate."],respondsToFirstAttempt:"Check whether learners now separate the principal from interest and apply the rate correctly.",reflectionPrompt:"What did you misunderstand before the explanation, and what changed?",transferTask:"Invent two fictional loan offers and compare the interest amounts for one year. Explain which costs less."};
const lesson=parseGeneratedHqlsLesson({title:"Simple interest",lessonIntent:context.objective,stages:fixture},6);
const validation=validateHqlsLesson(lesson,context.topic,true);
assert.equal(validation.passed,true,JSON.stringify(validation.violations));
assert.equal(Object.keys(validation.stageValidation).length,6);
assert(!("trial_second" in validation.stageValidation));
assertCompleteHqlsStages(toLessonStageInputs(lesson,validation));
// The school reader browser uses the content validated by the actual generator contract, not placeholder stages.
const readerFixture=JSON.parse(readFileSync(new URL("./fixtures/hqls-reader-lessons.json",import.meta.url),"utf8"));
assert.deepEqual(parseGeneratedHqlsLesson(readerFixture.current,6),lesson);
assert.equal(validateHqlsLesson(parseGeneratedHqlsLesson(readerFixture.current,6),context.topic,true).passed,true);
assertCompleteHqlsStages(toLessonStageInputs(parseGeneratedHqlsLesson(readerFixture.legacy,7),validateHqlsLesson(parseGeneratedHqlsLesson(readerFixture.legacy,7))));
const invalid={...lesson,stages:lesson.stages.map(s=>s.stageKey==="integration"?{...s,respondsToFirstAttempt:"",reflectionPrompt:"",transferTask:""}:s)};
const failures=validateHqlsLesson(invalid,context.topic).violations.map(v=>v.code);
for(const code of ["integration_demonstration_missing","integration_reflection_missing","integration_transfer_missing"])assert(failures.includes(code),code);
const wrongKey={...lesson,stages:lesson.stages.map(s=>s.stageNumber===6?{...s,stageKey:"trial_second"}:s)};
assert.throws(()=>parseGeneratedHqlsLesson(wrongKey,6));
const legacy={...lesson,stages:[...lesson.stages.slice(0,5),{...fixture[5],stageKey:"trial_second",title:"Trial — Second Attempt",reflectionPrompt:"",transferTask:""},{...fixture[5],stageNumber:7}]};
assert.equal(parseGeneratedHqlsLesson(legacy,7).stages.length,7);
assert.throws(()=>parseGeneratedHqlsLesson(legacy,6));
assertCompleteHqlsStages(toLessonStageInputs(parseGeneratedHqlsLesson(legacy),validateHqlsLesson(parseGeneratedHqlsLesson(legacy))));
const regen=buildStageRegenerationPrompt({lesson,targetStage:fixture[5],action:"improve",lessonContext:"Example context"});
assert(regen.includes('stageNumber 6 and stageKey "integration"'));
assert(!regen.includes("Stage 7"));
const repair=buildHqlsRepairPrompt(context,invalid,validateHqlsLesson(invalid));
assert(repair.includes("six-stage lesson"));
assert(!repair.includes("Stage 7"));
const missing={...lesson,stages:lesson.stages.map(s=>s.stageKey==="integration"?{...s,transferTask:"Use the four new scenarios below to complete the assignment."}:s)};
assert(checkPromisedMaterials(missing).some(issue=>issue.stageNumber===6));
assert.equal(hqlsStageDefinitions(7)[6].key,"integration");
const route=readFileSync(new URL("../app/api/hqls/route.ts",import.meta.url),"utf8");
assert(route.includes("parseGeneratedHqlsLesson(generated.data, 6)"));
assert(route.includes("body.stages.length !== current.stages.length"));
assert(route.includes("replacement.stageKey !== targetStage.stageKey"));
const sql=readFileSync(new URL("../supabase/migrations/20261201090000_hqls_six_stage_integration.sql",import.meta.url),"utf8");
assert(sql.includes("create_hqls_lesson_draft_v2"));
assert(sql.includes("(created_lesson_id, 6, 'integration'"));
assert(!sql.includes("delete from public.lesson_stages"));
console.log("HQLS Integration checks passed: six-stage generation, legacy compatibility, pacing, materials, editing, regeneration and persistence contracts.");
