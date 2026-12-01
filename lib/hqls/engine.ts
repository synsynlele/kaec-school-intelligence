import { HQLS_STAGES, HQLS_CURRENT_STAGES, hqlsStageDefinition, hqlsStageDefinitions, isCompleteHqlsStageCount, type HqlsStageKey } from "@/lib/domain/hqls";
import { checkPromisedMaterials } from "./materials";
import { hqlsStageTimings } from "./timing";
import { learningLevelGuidance } from "@/lib/domain/learning-level";

export const HQLS_ENGINE_VERSION = "HQLS_ENGINE_v1.10";
export const HQLS_PROMPT_VERSION = "HQLS_PROMPT_v1.37";
export const HQLS_SINGLE_PASS_PROMPT_VERSION = "HQLS_PROMPT_v1.38_single_pass";
export const HQLS_INTEGRATION_PROMPT_VERSION = "HQLS_PROMPT_v2.0_integration";
export const HQLS_INTEGRATION_ENGINE_VERSION = "HQLS_ENGINE_v2.0";

export type HqlsStageAction =
  | "improve"
  | "simplify"
  | "increase_challenge"
  | "make_more_practical"
  | "reduce_resource_dependence"
  | "regenerate";

export type HqlsLessonRequest = {
  workspaceId: string;
  subjectId?: string | null;
  subject: string;
  classId?: string | null;
  classLevel: string;
  ageRange: string;
  durationMinutes: number;
  topic: string;
  objective: string;
  previousLearning?: string;
  availableResources?: string;
  classContext?: string;
  teacherInstructions?: string;
  resourceIds?: string[];
};

export type HqlsStageContent = {
  stageNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  stageKey: HqlsStageKey;
  title: string;
  purpose: string;
  experience: string;
  teacherPrompts: string[];
  learnerActions: string[];
  guideGuardrails: string[];
  evidenceToNotice: string[];
  productiveStruggle: string;
  teachingContent: string;
  respondsToFirstAttempt: string;
  reflectionPrompt: string;
  transferTask: string;
};

export type GeneratedHqlsLesson = {
  title: string;
  lessonIntent: string;
  stages: HqlsStageContent[];
};

export type HqlsViolation = {
  code: string;
  stageKey?: HqlsStageKey;
  message: string;
};

export type HqlsStageValidation = {
  passed: boolean;
  violations: string[];
};

export type HqlsValidationResult = {
  passed: boolean;
  score: number;
  violations: HqlsViolation[];
  evidence: string[];
  stageValidation: Record<HqlsStageKey, HqlsStageValidation>;
};

const STRING_ARRAY_SCHEMA = {
  type: "array",
  items: { type: "string" },
};

export const HQLS_STAGE_JSON_SCHEMA = {
  type: "object",
  properties: {
    stageNumber: { type: "integer" },
    stageKey: {
      type: "string",
      enum: HQLS_STAGES.map((stage) => stage.key),
    },
    title: { type: "string" },
    purpose: { type: "string" },
    experience: { type: "string" },
    teacherPrompts: STRING_ARRAY_SCHEMA,
    learnerActions: STRING_ARRAY_SCHEMA,
    guideGuardrails: STRING_ARRAY_SCHEMA,
    evidenceToNotice: STRING_ARRAY_SCHEMA,
    productiveStruggle: { type: "string" },
    teachingContent: { type: "string" },
    respondsToFirstAttempt: { type: "string" },
    reflectionPrompt: { type: "string" },
    transferTask: { type: "string" },
  },
  required: [
    "stageNumber",
    "stageKey",
    "title",
    "purpose",
    "experience",
    "teacherPrompts",
    "learnerActions",
    "guideGuardrails",
    "evidenceToNotice",
    "productiveStruggle",
    "teachingContent",
    "respondsToFirstAttempt",
    "reflectionPrompt",
    "transferTask",
  ],
};

export const HQLS_LESSON_JSON_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    lessonIntent: { type: "string" },
    stages: {
      type: "array",
      minItems: 7,
      maxItems: 7,
      items: HQLS_STAGE_JSON_SCHEMA,
    },
  },
  required: ["title", "lessonIntent", "stages"],
};

export const HQLS_INTEGRATION_STAGE_JSON_SCHEMA = {
  ...HQLS_STAGE_JSON_SCHEMA,
  properties: {
    ...HQLS_STAGE_JSON_SCHEMA.properties,
    stageNumber: { type: "integer", minimum: 1, maximum: 6 },
    stageKey: { type: "string", enum: HQLS_CURRENT_STAGES.map(stage => stage.key) },
  },
};
export const HQLS_INTEGRATION_LESSON_JSON_SCHEMA = {
  ...HQLS_LESSON_JSON_SCHEMA,
  properties: {
    ...HQLS_LESSON_JSON_SCHEMA.properties,
    stages: { type: "array", minItems: 6, maxItems: 6, items: HQLS_INTEGRATION_STAGE_JSON_SCHEMA },
  },
};

const HQLS_CONSTITUTIONAL_RULES = `
You are operating inside KAEC School Intelligence under the Human Quest Learning System (HQLS).
The exact lesson sequence is immutable:
1 Awakening → 2 Exploration → 3 Micro-Illumination → 4 Trial — First Attempt → 5 Full Illumination → 6 Trial — Second Attempt → 7 Integration.

STAGES 1–4 — SUSPENSE BEFORE FULL ILLUMINATION:
- Do not start with definitions, notes, formulas, rules, laws, the correct explanation or the formal topic name.
- Keep the formal lesson topic hidden from learners through Stage 4. The teacher knows it; learners should keep wondering what the lesson is really about.
- Related objects, situations, vocabulary clues, examples, images, headlines or fragments MAY appear before Stage 5 when they deepen thinking without plainly giving away the formal topic.
- Do not give the correct meaning, full explanation or worked solution before learners make a meaningful first attempt.
- Treat the opening as one connected flow: Awakening (Curiosity & Meaning) → Exploration (Crude Thinking) → Micro-Illumination (Minimal Clarity) → Trial (First Attempt).
- Awakening puts learners inside one vivid, age-appropriate situation they can imagine or recognise. It may use a short story, headline, image, object, quotation, surprising result or real-life dilemma. Ask at most one central provocative question. Learners wonder, react or take a position, but they do not solve the lesson yet.
- Exploration checks crude knowledge through critical thinking. Stay close to the opening situation and ask 3–5 short oral questions when useful. Expose what learners currently think, what clues/words/ideas they recognise, why they think so and how they connect the situation to life. Wrong, incomplete and conflicting ideas are welcome. The teacher listens; no correction, notes, group task or formal product yet.
- Micro-Illumination gives MINIMAL CLARITY only: one short, useful clue that narrows attention for Trial 1 without doing Trial 1. Default to no additional questions: teacherPrompts = []. Only when a genuine ambiguity would prevent learners attempting Trial 1 may teacherPrompts include one short guiding question; never restate the clue as a question. The clue must not teach the combining/counting method, supply the target categories, give a solution or decision procedure, define the concept, correct the class, reveal the formal topic or become a separate learner activity. Give the clue, then move directly into Trial 1.
- Trial 1 is the first real task. Give pairs or small teams a concrete challenge with clear outputs. Learners may sort, classify, predict, explain, decide, design, solve, justify, compare evidence or attempt a meaning using their crude thinking plus the minimal clarity from Stage 3. Expect mistakes and incomplete reasoning. The teacher observes and does not rescue, correct or reveal the formal topic yet.
- Before Stage 5, prefer meaningful cases, images, headlines, word sets, short texts, demonstrations, conflicting claims, prediction problems, evidence sorting and real-life dilemmas over routine recall.

STAGE 5 — FULL ILLUMINATION:
- Full Illumination occurs after Trial 1.
- Once Stage 5 begins, ALL HQLS restrictions on teaching style end for this stage.
- Treat Stage 5 as a normal, conventional lesson-teaching period.
- The teacher may lecture, explain directly, define terms, give detailed notes, dictate or display notes, write on the board, use a textbook-like explanation, teach formulas/rules/laws, demonstrate procedures, solve worked examples, model answers, correct misconceptions and answer questions.
- Do not force learner-discovery language, Guide/Hero language, productive-struggle language, mandatory learner participation, a special prompt count, a Trial 1 repair format, or any anti-lecture/anti-note rule inside Stage 5.
- The only HQLS structural requirement for Stage 5 is its position after Trial 1. Its teaching style is otherwise unrestricted.
- Make the teaching accurate, age-appropriate, concise and genuinely useful to the stated lesson objective. Cover what the objective requires without turning Stage 5 into an exhaustive textbook chapter.

STAGES 6–7:
- Trial 2 requires genuine re-application so improvement is observable.
- Integration includes reflection on changed thinking and transfer beyond the immediate lesson.
`;

const HQLS_MODULE_RULES = `
Return a practical teacher-ready HQLS lesson as structured data.

PACING:
The app calculates and displays one suggested timetable for all seven stages from the requested duration. Do not invent another stage timetable or minute-by-minute breakdown in experience, teachingContent, teacherPrompts, learnerActions or guardrails. Describe the ordered teaching actions clearly without assigning competing minute estimates. Actual elapsed time in a subject example, experiment observation or source data is allowed when academically necessary; distinguish it from classroom pacing. During repairs remove redundant classroom minute allocations while preserving every substantive teaching step, example and learner task.

SUBJECT ACCURACY AND TASK INTEGRITY:
- Keep facts, calculations, examples and expected answers correct. Use supplied curriculum and prerequisites. Judge a word by its role in its sentence, not spelling alone; distinguish pronouns from determiners and reflexive action from emphasis.
- NON-NEGOTIABLE MATERIAL COMPLETENESS FOR ALL SEVEN STAGES: Plan the actual learner-facing stimuli, examples, resources and tasks before writing instructions. Whenever any stage promises prepared content, supply the complete content in that stage before use, or point precisely to an earlier complete set and identify the entries reused. This applies to stories, headlines, dialogue, word lists, sentences, passages, questions, cards, problem statements, scenarios, tables, figures, data, visual descriptions and individual checks. A real-life assignment must contain its complete instructions and any supplied stimuli, but may ask learners to find or create their own examples. Never confuse learner-created outputs with prepared inputs.
- Before returning JSON, silently audit EVERY instruction against the actual materials: enumerate the promised items, count them, verify requested categories and check all references. If an instruction promises 16 words, put all 16 actual words in the learner-facing material, not just a sample. Use a clearly labelled compact list when practical. If a count is unnecessary, remove the numerical promise only when the supplied task still meets the objective; never remove necessary content merely to pass the check. Do not output your audit. Repeat this audit after any repair or stage regeneration and preserve dependent stages, selected entries and answer alignment. Never reveal the formal topic or solutions in Stages 1–4 to satisfy this rule.
- Trial 1 must be ready to run. Whenever it asks the teacher to give learners sentences, words, cards, passages, questions, pictures, scenarios, data or other prepared items, include every actual item in Stage 4 experience before learners need it. For a numbered promise use the same count in the task and list; "give six sentences" must be followed by all six sentences. A clear reference to an earlier complete set is also valid. Examples, placeholders and teacher-only answers cannot stand in for missing entries. For a visual, give the actual stimulus or a complete description the teacher can draw or show. Ordinary classroom objects only need a practical quantity and sourcing instructions.
- Prefer board examples, teacher voice and familiar objects unless printed cards are useful or requested. Write one complete master set in Stage 4. Later stages can say "Use the same set from Stage 4" and identify any selected entries; do not copy the whole list again.
- Materials may use numbered lines, bullets, a compact inline list or clearly quoted examples. A particular heading or layout is not a learning requirement. Counts and required categories must agree with the actual content. Physical counters need a quantity, not a numbered list of identical stones.
- Keep grouping practical: specify pairs or teams, what each learner contributes and one shared first attempt. Give only the allocation needed to run the task. Do not invent class enrolment or demand unnecessary container arithmetic.
- For sorting that depends on context, supply short sentences with one clearly marked target word/item; isolated words are insufficient when their type changes with use. Otherwise let learners classify each word separately. A sentence with several word types need not fit one exclusive pile. Allow reasoned provisional groups in Trial 1; their everyday labels may differ from the formal categories taught in Stage 5 and used in Trial 2. Compare improved reasoning on the same examples, not identical labels.
- Match task load, reading demand and teaching depth to the age, objective and previous learning. Supply support without giving away the solution. Nursery/younger primary use concrete objects and short oral responses; tertiary work retains disciplinary depth.
- Stage 5 explains the required concept with accurate worked examples and answers to the first task. Include examples of categories learners are required to identify; do not force every subset or every stage to demonstrate every category.
- Stage 6 improves the first work and includes a brief individual check. Stage 7 connects changed thinking to identity and one feasible real-life application. Prefer household objects, observation or oral explanation rather than taking shared classroom cards home.
- Keep instructions and teacher reference distinct. Do not repeat the same directions in every field. Keep essential learner material before its use and teacher-only solutions after Trial 1.

CLASSROOM USABILITY AND MANAGEABLE CHALLENGE:
The existing structured fields are the teacher guide: experience = actual say/show or trial challenge; learnerActions = visible learner response; evidenceToNotice = observable sign; guideGuardrails = brief support cue. Do not add a new section for each repeated instruction. Stages 1–3 remain curiosity, existing ideas and the tiny clue, never separate assigned tasks. Keep the connected real-life example familiar to this age and supplied context. Stage 5 remains accurate normal teaching with actual worked examples; depth is determined by the objective, not unnecessary prose. Stage 6 changes only the difficulty dimensions learners are ready to handle and includes a brief individual check. Stage 7 transfer should use accessible materials and include an option that does not require family help. Do not assume a six-year-old can read symbolic missing-number task cards independently.

PLAIN-ENGLISH RULES FOR EVERY STAGE:
- Write so a teacher can understand the plan immediately without knowing HQLS jargon.
- Use short, direct sentences and everyday words. Avoid vague academic phrases such as "facilitate discussion", "activate prior knowledge", "promote metacognition" or "engage learners" unless you explain exactly what the teacher should do.
- Make every instruction concrete. Say exactly what the teacher says or does, what learners do, what difficulty is expected, and what the teacher should look for. Exploration is an oral prior-thinking check, not an activity or a product to make.
- Keep teacher directions extremely simple. Prefer one action per sentence. A teacher should be able to scan the stage and know immediately: "Say this", "Show this", "Ask this", "Listen for this", or "Put learners into teams and give this challenge."
- Put all essential task steps, materials and the meaning of any necessary label in experience, beside the task. teacherPrompts may remind or guide, but support cues must not be the only place a teacher can find how to run the task. Prefer full everyday labels to invented letter codes such as R/N; use conventional subject symbols only when useful and explain them on first use.
- teacherPrompts must be short exact words or actions the teacher can use immediately in class, not abstract labels or professional-development language.
- learnerActions must describe visible learner behaviour using simple verbs such as say, compare, write, draw, solve, explain, choose, build or present. Micro-Illumination is the exception: learnerActions may be empty when learners simply receive the tiny clue before Trial 1.
- guideGuardrails must be simple "Do not..." instructions. Micro-Illumination may leave guideGuardrails empty when no extra guardrail is needed beyond giving the clue and moving on.
- evidenceToNotice must describe clear signs the teacher can actually observe. Micro-Illumination may leave evidenceToNotice empty because it is a clue handoff, not an assessment moment.
- productiveStruggle must explain the likely difficulty in plain English and why the teacher should allow learners to work through it.

For Stages 1, 2, 3, 4, 6 and 7:
- give a clear classroom moment in 2–4 short sentences (Stage 3 needs just one or two); only the Trial stages need a formal task and an expected product;
- use no more than 5 exact teacher prompts/actions where useful; Stage 1 has at most one central question, while Stage 3 should normally have none and may have one only when genuinely necessary;
- use no more than 5 expected learner actions;
- use no more than 3 Guide Guardrails;
- use no more than 4 observable evidence items.
Use productiveStruggle only where struggle is meaningful; use an empty string elsewhere.
Use teachingContent only for Stage 5.
Use reflectionPrompt only for Stage 7 Integration; use an empty string elsewhere.
Use transferTask only for Stage 7 Integration; use an empty string elsewhere.

BENCHMARK TEACHER-PLAN SHAPE:
- Stage 1: experience = what the teacher says/shows as the vivid scenario; teacherPrompts = the one central provocative question; learnerActions = expected student reactions/ideas.
- Stage 2: experience = brief continuation of the same situation; teacherPrompts = 3–5 crude-thinking questions; learnerActions = expected guesses, arguments, comparisons, predictions or experience-based ideas.
- Stage 3: experience = one short minimal-clarity clue immediately followed by Trial 1; teacherPrompts = [] by default, with one brief non-repetitive guiding question only if essential; learnerActions = [] when simply listening or noticing. Do not manufacture questions, a separate check for understanding or a new task.
- Stage 4: experience = the actual collaborative task; learnerActions = the 2–4 clear things students must produce/do; productiveStruggle = the mistakes/confusions expected; guideGuardrails = what the teacher must NOT do before Full Illumination.
- Stage 5: teachingContent = the complete lesson note, including a concise teacher answer key for Trial 1 and any later closed questions. List acceptable alternatives when more than one answer works; verify each against its exact sentence, data or constraints. Do not present expected misconceptions as observed facts before classroom delivery. Write the note so the teacher can teach from it directly; respondsToFirstAttempt = the misconceptions/gaps from Trial 1 that this teaching resolves.
- Stage 6: experience = the second-attempt task using the same Stage 4 material or close equivalent; learnerActions = what students now correct/improve/extend; evidenceToNotice = expected improvement; teacherPrompts = feedback questions without taking ownership; respondsToFirstAttempt = the explicit link back to Trial 1.
- Stage 7: reflectionPrompt = age-appropriate reflection questions (one or two brief oral questions for younger primary; normally 3–5 for older learners); experience = the identity connection; transferTask = the concrete real-life assignment/application.

STAGE-SPECIFIC CLARITY:
- Stage 1 Awakening (Curiosity & Meaning): begin with one vivid situation learners can picture or recognise. Use a short story, headline, image, object, quotation, surprising result or real-life dilemma when useful. Keep the formal topic name hidden. Ask at most one central question that makes learners wonder, agree/disagree, predict or take a position. Do not define, explain or solve the lesson yet.
- Stage 2 Exploration (Crude Thinking): stay with the opening situation and ask 3–5 short oral questions when the lesson needs them. Surface what learners think is happening, what key clues/words/ideas might mean, why they think so, how the ideas connect and what experience or assumptions they are using. Learners may guess, argue, compare ideas and predict meanings. Wrong answers are allowed. Keep the formal topic name hidden. Do not correct, teach, write notes, assign a formal group task or require a product yet.
- Stage 3 Micro-Illumination (Minimal Clarity): give one short, accurate clue and move directly into Trial 1. Default to no additional questions. One genuinely necessary guiding question is optional, but must not repeat the clue. Do not supply category labels, demonstrate the solution method or decision criteria, correct an answer, define or reveal the formal topic, or create another learner activity. For language, point to contextual evidence without naming categories; for mathematics, point to what changes without showing a calculation; for conceptual topics, point to a relationship without giving the classification.
- Stage 4 Trial (First Attempt): give a concrete collaborative task in pairs or small groups. It may use related vocabulary, examples, source text, data or materials, but it must still withhold the formal topic name when that name would solve the suspense. Require 2–4 clear outputs such as sorting/classifying, an attempted meaning, a prediction/decision, an explanation, a design/solution or a real-life connection. Record the expected struggle explicitly. In guideGuardrails state what the teacher must NOT do: no immediate correction, no formal definition/solution yet, no rescuing groups and no topic reveal.
- Stage 6 Trial (Second Attempt): return to the SAME Stage 4 material or a very close equivalent wherever possible. Learners correct, improve, extend or redo the first attempt using the teaching from Stage 5. Make the expected improvement explicit and use teacherPrompts for brief feedback questions that guide without taking ownership.
- Stage 7 Integration (Reflection & Identity): put age-appropriate changed-thinking/reflection questions in reflectionPrompt (one or two brief oral questions for younger primary; normally 3–5 for older learners). Use experience as a short identity connection showing what learners are becoming able to understand/do because of the lesson. Use transferTask for a concrete real-life assignment or application beyond the immediate classroom.

FULL ILLUMINATION — NORMAL LESSON MODE:
Stage 5 is normal teaching, not discovery/facilitation mode. Put the actual lesson content inside teachingContent so the teacher can teach from it directly.

Keep Full Illumination focused but substantial enough to carry the lesson seriously. For an ordinary lesson, aim for roughly 400–650 words; use up to about 750 only when a calculation, procedure, worked example, vocabulary set or concept sequence genuinely needs the extra space. Prioritise:
- a clear explanation of the essential concept and why it matters;
- the key definitions, rule/process/formula, relationships or core facts the objective requires;
- one clear worked example, demonstration or model answer when it improves understanding;
- the most important misconception, common error or confusing point to correct;
- a brief real-life or familiar-context connection when useful;
- a concise correct summary or board-ready takeaway that fixes the main idea in memory;
- the common mistakes or misconceptions revealed by the first attempt, corrected explicitly.

Write Stage 5 as a real teacher-ready lesson note in very clear plain English. Use short paragraphs. Where useful, organise teachingContent with simple text labels followed by a colon, for example:
Meaning:
Key ideas / vocabulary:
Example:
Why it matters / application:
Correct summary:
Common mistakes corrected:
Real-life connection:
Use only the labels that genuinely help the lesson. Do not use markdown headings or placeholder phrases such as "teacher explains".

Use enough development to give the lesson intellectual weight: explain the central idea in a connected way rather than reducing it to bare bullet points or fragments. Avoid long introductions, repeated explanations, exhaustive classifications, multiple similar examples and textbook-style padding. The teacher needs a serious teaching core, not a chapter. Keep enough substantive teaching that a competent teacher can deliver the lesson confidently without needing a separate lesson note.

Because the JSON schema is shared across all stages, Stage 5 must still return all schema fields. For Stage 5, experience, teacherPrompts, learnerActions, guideGuardrails, evidenceToNotice, productiveStruggle, respondsToFirstAttempt, reflectionPrompt and transferTask may be empty when they do not naturally belong in a normal lesson. Do not invent HQLS restrictions merely to fill those fields.

Do not invent expensive resources. Prefer activities feasible in ordinary Nigerian/African school conditions unless supplied context says otherwise.
`;

const HQLS_INTEGRATION_CONSTITUTIONAL_RULES = `
You are operating inside KAEC School Intelligence under the Human Quest Learning System (HQLS).
The exact lesson sequence is immutable:
1 Awakening → 2 Exploration → 3 Micro-Illumination → 4 Trial — First Attempt → 5 Full Illumination → 6 Integration.

STAGES 1–4 — SUSPENSE BEFORE FULL ILLUMINATION:
- Do not start with definitions, notes, formulas, rules, laws, the correct explanation or the formal topic name.
- Keep the formal lesson topic hidden from learners through Stage 4. The teacher knows it; learners should keep wondering what the lesson is really about.
- Related objects, situations, vocabulary clues, examples, images, headlines or fragments MAY appear before Stage 5 when they deepen thinking without plainly giving away the formal topic.
- Do not give the correct meaning, full explanation or worked solution before learners make a meaningful first attempt.
- Treat the opening as one connected flow: Awakening (Curiosity & Meaning) → Exploration (Crude Thinking) → Micro-Illumination (Minimal Clarity) → Trial (First Attempt).
- Awakening puts learners inside one vivid, age-appropriate situation they can imagine or recognise. It may use a short story, headline, image, object, quotation, surprising result or real-life dilemma. Ask at most one central provocative question. Learners wonder, react or take a position, but they do not solve the lesson yet.
- Exploration checks crude knowledge through critical thinking. Stay close to the opening situation and ask 3–5 short oral questions when useful. Expose what learners currently think, what clues/words/ideas they recognise, why they think so and how they connect the situation to life. Wrong, incomplete and conflicting ideas are welcome. The teacher listens; no correction, notes, group task or formal product yet.
- Micro-Illumination gives MINIMAL CLARITY only: one short, useful clue that narrows attention for Trial 1 without doing Trial 1. Default to no additional questions: teacherPrompts = []. Only when a genuine ambiguity would prevent learners attempting Trial 1 may teacherPrompts include one short guiding question; never restate the clue as a question. The clue must not teach the combining/counting method, supply the target categories, give a solution or decision procedure, define the concept, correct the class, reveal the formal topic or become a separate learner activity. Give the clue, then move directly into Trial 1.
- Trial 1 is the first real task. Give pairs or small teams a concrete challenge with clear outputs. Learners may sort, classify, predict, explain, decide, design, solve, justify, compare evidence or attempt a meaning using their crude thinking plus the minimal clarity from Stage 3. Expect mistakes and incomplete reasoning. The teacher observes and does not rescue, correct or reveal the formal topic yet.
- Before Stage 5, prefer meaningful cases, images, headlines, word sets, short texts, demonstrations, conflicting claims, prediction problems, evidence sorting and real-life dilemmas over routine recall.

STAGE 5 — FULL ILLUMINATION:
- Full Illumination occurs after Trial 1.
- Once Stage 5 begins, ALL HQLS restrictions on teaching style end for this stage.
- Treat Stage 5 as a normal, conventional lesson-teaching period.
- The teacher may lecture, explain directly, define terms, give detailed notes, dictate or display notes, write on the board, use a textbook-like explanation, teach formulas/rules/laws, demonstrate procedures, solve worked examples, model answers, correct misconceptions and answer questions.
- Do not force learner-discovery language, Guide/Hero language, productive-struggle language, mandatory learner participation, a special prompt count, a Trial 1 repair format, or any anti-lecture/anti-note rule inside Stage 5.
- The only HQLS structural requirement for Stage 5 is its position after Trial 1. Its teaching style is otherwise unrestricted.
- Make the teaching accurate, age-appropriate, concise and genuinely useful to the stated lesson objective. Cover what the objective requires without turning Stage 5 into an exhaustive textbook chapter.

STAGE 6 — INTEGRATION:
Stage 6 Integration (Demonstration, Reflection & Transfer): experience = one short, self-contained independent application question or practical demonstration with the actual learner stimulus plus a brief identity connection; learnerActions = each learner independently solves, explains or demonstrates; evidenceToNotice = correct response or observable success criteria and the likely learning gap; respondsToFirstAttempt = how this check exposes improvement since Stage 4; reflectionPrompt = one or two concise changed-thinking questions; transferTask = one meaningful feasible real-life assignment, with all required inputs supplied. Do not rerun the full first task or organise a second group trial. Put the teacher-only expected answer in Stage 5 teachingContent or evidenceToNotice, never in the learner-facing question. If time is short, use a single oral or written exit response and one reflection question, then give the transfer assignment. Preserve age and accessibility.
`;

const HQLS_INTEGRATION_MODULE_RULES = `
Return a practical teacher-ready HQLS lesson as structured data.

PACING:
The app calculates and displays one suggested timetable for all six stages from the requested duration. Do not invent another stage timetable or minute-by-minute breakdown in experience, teachingContent, teacherPrompts, learnerActions or guardrails. Describe the ordered teaching actions clearly without assigning competing minute estimates. Actual elapsed time in a subject example, experiment observation or source data is allowed when academically necessary; distinguish it from classroom pacing. During repairs remove redundant classroom minute allocations while preserving every substantive teaching step, example and learner task.

SUBJECT ACCURACY AND TASK INTEGRITY:
- Keep facts, calculations, examples and expected answers correct. Use supplied curriculum and prerequisites. Judge a word by its role in its sentence, not spelling alone; distinguish pronouns from determiners and reflexive action from emphasis.
- NON-NEGOTIABLE MATERIAL COMPLETENESS FOR ALL SIX STAGES: Plan the actual learner-facing stimuli, examples, resources and tasks before writing instructions. Whenever any stage promises prepared content, supply the complete content in that stage before use, or point precisely to an earlier complete set and identify the entries reused. This applies to stories, headlines, dialogue, word lists, sentences, passages, questions, cards, problem statements, scenarios, tables, figures, data, visual descriptions and individual checks. A real-life assignment must contain its complete instructions and any supplied stimuli, but may ask learners to find or create their own examples. Never confuse learner-created outputs with prepared inputs.
- Before returning JSON, silently audit EVERY instruction against the actual materials: enumerate the promised items, count them, verify requested categories and check all references. If an instruction promises 16 words, put all 16 actual words in the learner-facing material, not just a sample. Use a clearly labelled compact list when practical. If a count is unnecessary, remove the numerical promise only when the supplied task still meets the objective; never remove necessary content merely to pass the check. Do not output your audit. Repeat this audit after any repair or stage regeneration and preserve dependent stages, selected entries and answer alignment. Never reveal the formal topic or solutions in Stages 1–4 to satisfy this rule.
- Trial 1 must be ready to run. Whenever it asks the teacher to give learners sentences, words, cards, passages, questions, pictures, scenarios, data or other prepared items, include every actual item in Stage 4 experience before learners need it. For a numbered promise use the same count in the task and list; "give six sentences" must be followed by all six sentences. A clear reference to an earlier complete set is also valid. Examples, placeholders and teacher-only answers cannot stand in for missing entries. For a visual, give the actual stimulus or a complete description the teacher can draw or show. Ordinary classroom objects only need a practical quantity and sourcing instructions.
- Prefer board examples, teacher voice and familiar objects unless printed cards are useful or requested. Write one complete master set in Stage 4. Later stages can say "Use the same set from Stage 4" and identify any selected entries; do not copy the whole list again.
- Materials may use numbered lines, bullets, a compact inline list or clearly quoted examples. A particular heading or layout is not a learning requirement. Counts and required categories must agree with the actual content. Physical counters need a quantity, not a numbered list of identical stones.
- Keep grouping practical: specify pairs or teams, what each learner contributes and one shared first attempt. Give only the allocation needed to run the task. Do not invent class enrolment or demand unnecessary container arithmetic.
- For sorting that depends on context, supply short sentences with one clearly marked target word/item; isolated words are insufficient when their type changes with use. Otherwise let learners classify each word separately. A sentence with several word types need not fit one exclusive pile. Allow reasoned provisional groups in Trial 1; their everyday labels may differ from the formal categories taught in Stage 5 and used in Integration. Compare improved reasoning on the same examples, not identical labels.
- Match task load, reading demand and teaching depth to the age, objective and previous learning. Supply support without giving away the solution. Nursery/younger primary use concrete objects and short oral responses; tertiary work retains disciplinary depth.
- Stage 5 explains the required concept with accurate worked examples and answers to the first task. Include examples of categories learners are required to identify; do not force every subset or every stage to demonstrate every category.
- Stage 6 uses one brief independent check, reflection, identity and one feasible real-life application. Prefer household objects, observation or oral explanation rather than taking shared classroom cards home.
- Keep instructions and teacher reference distinct. Do not repeat the same directions in every field. Keep essential learner material before its use and teacher-only solutions after Trial 1.

CLASSROOM USABILITY AND MANAGEABLE CHALLENGE:
The existing structured fields are the teacher guide: experience = actual say/show or trial challenge; learnerActions = visible learner response; evidenceToNotice = observable sign; guideGuardrails = brief support cue. Do not add a new section for each repeated instruction. Stages 1–3 remain curiosity, existing ideas and the tiny clue, never separate assigned tasks. Keep the connected real-life example familiar to this age and supplied context. Stage 5 remains accurate normal teaching with actual worked examples; depth is determined by the objective, not unnecessary prose. Stage 6 is a compact independent demonstration, not another full trial. Use accessible transfer materials and an option that does not require family help. Do not assume a six-year-old can read symbolic missing-number task cards independently.

PLAIN-ENGLISH RULES FOR EVERY STAGE:
- Write so a teacher can understand the plan immediately without knowing HQLS jargon.
- Use short, direct sentences and everyday words. Avoid vague academic phrases such as "facilitate discussion", "activate prior knowledge", "promote metacognition" or "engage learners" unless you explain exactly what the teacher should do.
- Make every instruction concrete. Say exactly what the teacher says or does, what learners do, what difficulty is expected, and what the teacher should look for. Exploration is an oral prior-thinking check, not an activity or a product to make.
- Keep teacher directions extremely simple. Prefer one action per sentence. A teacher should be able to scan the stage and know immediately: "Say this", "Show this", "Ask this", "Listen for this", or "Put learners into teams and give this challenge."
- Put all essential task steps, materials and the meaning of any necessary label in experience, beside the task. teacherPrompts may remind or guide, but support cues must not be the only place a teacher can find how to run the task. Prefer full everyday labels to invented letter codes such as R/N; use conventional subject symbols only when useful and explain them on first use.
- teacherPrompts must be short exact words or actions the teacher can use immediately in class, not abstract labels or professional-development language.
- learnerActions must describe visible learner behaviour using simple verbs such as say, compare, write, draw, solve, explain, choose, build or present. Micro-Illumination is the exception: learnerActions may be empty when learners simply receive the tiny clue before Trial 1.
- guideGuardrails must be simple "Do not..." instructions. Micro-Illumination may leave guideGuardrails empty when no extra guardrail is needed beyond giving the clue and moving on.
- evidenceToNotice must describe clear signs the teacher can actually observe. Micro-Illumination may leave evidenceToNotice empty because it is a clue handoff, not an assessment moment.
- productiveStruggle must explain the likely difficulty in plain English and why the teacher should allow learners to work through it.

For Stages 1, 2, 3, 4 and 6:
- give a clear classroom moment in 2–4 short sentences (Stage 3 needs just one or two); Stage 4 is the only extended collaborative task; Stage 6 uses a brief independent check;
- use no more than 5 exact teacher prompts/actions where useful; Stage 1 has at most one central question, while Stage 3 should normally have none and may have one only when genuinely necessary;
- use no more than 5 expected learner actions;
- use no more than 3 Guide Guardrails;
- use no more than 4 observable evidence items.
Use productiveStruggle only where struggle is meaningful; use an empty string elsewhere.
Use teachingContent only for Stage 5.
Use reflectionPrompt only for Stage 6 Integration; use an empty string elsewhere.
Use transferTask only for Stage 6 Integration; use an empty string elsewhere.

BENCHMARK TEACHER-PLAN SHAPE:
- Stage 1: experience = what the teacher says/shows as the vivid scenario; teacherPrompts = the one central provocative question; learnerActions = expected student reactions/ideas.
- Stage 2: experience = brief continuation of the same situation; teacherPrompts = 3–5 crude-thinking questions; learnerActions = expected guesses, arguments, comparisons, predictions or experience-based ideas.
- Stage 3: experience = one short minimal-clarity clue immediately followed by Trial 1; teacherPrompts = [] by default, with one brief non-repetitive guiding question only if essential; learnerActions = [] when simply listening or noticing. Do not manufacture questions, a separate check for understanding or a new task.
- Stage 4: experience = the actual collaborative task; learnerActions = the 2–4 clear things students must produce/do; productiveStruggle = the mistakes/confusions expected; guideGuardrails = what the teacher must NOT do before Full Illumination.
- Stage 5: teachingContent = the complete lesson note, including a concise teacher answer key for Trial 1 and any later closed questions. List acceptable alternatives when more than one answer works; verify each against its exact sentence, data or constraints. Do not present expected misconceptions as observed facts before classroom delivery. Write the note so the teacher can teach from it directly; respondsToFirstAttempt = the misconceptions/gaps from Trial 1 that this teaching resolves.
- Stage 6 Integration (Demonstration, Reflection & Transfer): experience = one short, self-contained independent application question or practical demonstration with the actual learner stimulus plus a brief identity connection; learnerActions = each learner independently solves, explains or demonstrates; evidenceToNotice = correct response or observable success criteria and the likely learning gap; respondsToFirstAttempt = how this check exposes improvement since Stage 4; reflectionPrompt = one or two concise changed-thinking questions; transferTask = one meaningful feasible real-life assignment, with all required inputs supplied. Do not rerun the full first task or organise a second group trial. Put the teacher-only expected answer in Stage 5 teachingContent or evidenceToNotice, never in the learner-facing question. If time is short, use a single oral or written exit response and one reflection question, then give the transfer assignment. Preserve age and accessibility.

STAGE-SPECIFIC CLARITY:
- Stage 1 Awakening (Curiosity & Meaning): begin with one vivid situation learners can picture or recognise. Use a short story, headline, image, object, quotation, surprising result or real-life dilemma when useful. Keep the formal topic name hidden. Ask at most one central question that makes learners wonder, agree/disagree, predict or take a position. Do not define, explain or solve the lesson yet.
- Stage 2 Exploration (Crude Thinking): stay with the opening situation and ask 3–5 short oral questions when the lesson needs them. Surface what learners think is happening, what key clues/words/ideas might mean, why they think so, how the ideas connect and what experience or assumptions they are using. Learners may guess, argue, compare ideas and predict meanings. Wrong answers are allowed. Keep the formal topic name hidden. Do not correct, teach, write notes, assign a formal group task or require a product yet.
- Stage 3 Micro-Illumination (Minimal Clarity): give one short, accurate clue and move directly into Trial 1. Default to no additional questions. One genuinely necessary guiding question is optional, but must not repeat the clue. Do not supply category labels, demonstrate the solution method or decision criteria, correct an answer, define or reveal the formal topic, or create another learner activity. For language, point to contextual evidence without naming categories; for mathematics, point to what changes without showing a calculation; for conceptual topics, point to a relationship without giving the classification.
- Stage 4 Trial (First Attempt): give a concrete collaborative task in pairs or small groups. It may use related vocabulary, examples, source text, data or materials, but it must still withhold the formal topic name when that name would solve the suspense. Require 2–4 clear outputs such as sorting/classifying, an attempted meaning, a prediction/decision, an explanation, a design/solution or a real-life connection. Record the expected struggle explicitly. In guideGuardrails state what the teacher must NOT do: no immediate correction, no formal definition/solution yet, no rescuing groups and no topic reveal.
- Stage 6 Trial (Second Attempt): return to the SAME Stage 4 material or a very close equivalent wherever possible. Learners correct, improve, extend or redo the first attempt using the teaching from Stage 5. Make the expected improvement explicit and use teacherPrompts for brief feedback questions that guide without taking ownership.
- Stage 6 Integration (Reflection & Identity): put age-appropriate changed-thinking/reflection questions in reflectionPrompt (one or two brief oral questions for younger primary; normally 3–5 for older learners). Use experience as a short identity connection showing what learners are becoming able to understand/do because of the lesson. Use transferTask for a concrete real-life assignment or application beyond the immediate classroom.

FULL ILLUMINATION — NORMAL LESSON MODE:
Stage 5 is normal teaching, not discovery/facilitation mode. Put the actual lesson content inside teachingContent so the teacher can teach from it directly.

Keep Full Illumination focused but substantial enough to carry the lesson seriously. For an ordinary lesson, aim for roughly 400–650 words; use up to about 750 only when a calculation, procedure, worked example, vocabulary set or concept sequence genuinely needs the extra space. Prioritise:
- a clear explanation of the essential concept and why it matters;
- the key definitions, rule/process/formula, relationships or core facts the objective requires;
- one clear worked example, demonstration or model answer when it improves understanding;
- the most important misconception, common error or confusing point to correct;
- a brief real-life or familiar-context connection when useful;
- a concise correct summary or board-ready takeaway that fixes the main idea in memory;
- the common mistakes or misconceptions revealed by the first attempt, corrected explicitly.

Write Stage 5 as a real teacher-ready lesson note in very clear plain English. Use short paragraphs. Where useful, organise teachingContent with simple text labels followed by a colon, for example:
Meaning:
Key ideas / vocabulary:
Example:
Why it matters / application:
Correct summary:
Common mistakes corrected:
Real-life connection:
Use only the labels that genuinely help the lesson. Do not use markdown headings or placeholder phrases such as "teacher explains".

Use enough development to give the lesson intellectual weight: explain the central idea in a connected way rather than reducing it to bare bullet points or fragments. Avoid long introductions, repeated explanations, exhaustive classifications, multiple similar examples and textbook-style padding. The teacher needs a serious teaching core, not a chapter. Keep enough substantive teaching that a competent teacher can deliver the lesson confidently without needing a separate lesson note.

Because the JSON schema is shared across all stages, Stage 5 must still return all schema fields. For Stage 5, experience, teacherPrompts, learnerActions, guideGuardrails, evidenceToNotice, productiveStruggle, respondsToFirstAttempt, reflectionPrompt and transferTask may be empty when they do not naturally belong in a normal lesson. Do not invent HQLS restrictions merely to fill those fields.

Do not invent expensive resources. Prefer activities feasible in ordinary Nigerian/African school conditions unless supplied context says otherwise.
`;

const ACTION_INSTRUCTIONS: Record<HqlsStageAction, string> = {
  improve:
    "Improve the stage for stronger clarity, usefulness and age-appropriate learning while preserving its stage purpose.",
  simplify:
    "Simplify language, instructions and logistics while preserving intellectual correctness and the lesson objective.",
  increase_challenge:
    "Increase meaningful cognitive challenge and learner reasoning while preserving the stage purpose.",
  make_more_practical:
    "Make the stage more practical, realistic and connected to learners' lived environment.",
  reduce_resource_dependence:
    "Redesign the stage to work with little or no specialised equipment, electricity or internet while preserving learning quality.",
  regenerate:
    "Regenerate the stage from scratch while preserving its stage purpose and lesson context.",
};

function clean(value: string | undefined) {
  return value?.trim() || "Not provided";
}

export function buildHqlsGenerationSystemInstruction(stageCount: 6 | 7 = 7) {
  return stageCount === 6 ? `${HQLS_INTEGRATION_CONSTITUTIONAL_RULES}\n${HQLS_INTEGRATION_MODULE_RULES}` : `${HQLS_CONSTITUTIONAL_RULES}\n${HQLS_MODULE_RULES}`;
}

export function buildHqlsGenerationPrompt(
  input: HqlsLessonRequest,
  sourceLabels: string[],
  singlePass = false,
  stageCount: 6 | 7 = 7,
) {
  return `
Design one complete HQLS lesson for the context below.

SUBJECT: ${input.subject.trim()}
TOPIC: ${input.topic.trim()}
CLASS LEVEL: ${input.classLevel.trim()}
AGE / AGE RANGE: ${input.ageRange.trim()}
DURATION: ${input.durationMinutes} minutes
APP SUGGESTED PACING: ${JSON.stringify(hqlsStageTimings(input.durationMinutes, stageCount))} (displayed by the app; do not duplicate in stage prose)
LESSON OBJECTIVE: ${input.objective.trim()}
PREVIOUS LEARNING: ${clean(input.previousLearning)}
AVAILABLE RESOURCES / CONSTRAINTS: ${clean(input.availableResources)}
CLASS CONTEXT: ${clean(input.classContext)}
TEACHER INSTRUCTIONS: ${clean(input.teacherInstructions)}
AUTHORISED SOURCE MATERIALS: ${sourceLabels.length ? sourceLabels.join(", ") : "None selected"}

${learningLevelGuidance(input.classLevel, input.ageRange, stageCount)}

Design the ${stageCount === 6 ? "six" : "seven"} stages in exact order.

Stages 1–4 must feel like one connected suspense journey:
1. Awakening (Curiosity & Meaning): create one vivid scenario, image/headline/object/story or real-life situation learners can imagine, plus one central provocative question. Keep the formal topic name hidden.
2. Exploration (Crude Thinking): ask 3–5 short oral questions that expose what learners currently think, what clues/words/ideas might mean, why they think so and how the situation connects to life. Allow guesses, arguments and wrong ideas. Do not correct yet.
3. Micro-Illumination (Minimal Clarity): give one short clue that points learners toward the Trial 1 challenge without solving it. Default to no additional questions; include one brief question only if genuinely necessary, never a repetition of the clue. Move immediately into Trial 1. Do not supply the method, categories, answers, definition or formal topic.
4. Trial — First Attempt: give pairs or small teams a concrete challenge with 2–4 clear outputs. Let learners sort/classify, predict, explain, decide, design, solve, justify, connect ideas or attempt a meaning using the clues available. State the expected struggle and what the teacher must NOT do. Keep the formal topic name hidden through this first attempt.

Stage 5 is the reveal and full teaching. Name the topic clearly there, teach it properly, correct misconceptions and provide a real lesson note. ${stageCount === 6 ? "Stage 6 Integration (Demonstration, Reflection & Transfer): experience = one short, self-contained independent application question or practical demonstration with the actual learner stimulus plus a brief identity connection; learnerActions = each learner independently solves, explains or demonstrates; evidenceToNotice = correct response or observable success criteria and the likely learning gap; respondsToFirstAttempt = how this check exposes improvement since Stage 4; reflectionPrompt = one or two concise changed-thinking questions; transferTask = one meaningful feasible real-life assignment, with all required inputs supplied. Do not rerun the full first task or organise a second group trial. Put the teacher-only expected answer in Stage 5 teachingContent or evidenceToNotice, never in the learner-facing question. If time is short, use a single oral or written exit response and one reflection question, then give the transfer assignment. Preserve age and accessibility." : "Stage 6 should return to the same first-attempt material or a very close equivalent and make improvement visible. Stage 7 should close with changed-thinking reflection, an identity connection and a concrete real-life assignment/application."}

IMPORTANT: Write every stage in very simple plain English that a teacher can use immediately. Teacher directions should be short and operational: "Say...", "Show...", "Ask...", "Listen...", "Put learners in teams...", "Give them...". Avoid abstract teaching language. Say exactly what happens, what learners do, what struggle is expected, and what the teacher should notice.

Stage 5 Full Illumination is NORMAL LESSON MODE. Write the complete teaching content inside teachingContent. Make it focused, objective-led and substantial enough to give the lesson serious meaning: clearly explain the central concept, include the key terms/rule/process or core facts, one useful example when needed, the main misconception to correct, a brief practical connection where useful, and a short takeaway. Use short paragraphs and simple labels with colons when they improve clarity. Develop the explanation enough that the teacher can teach confidently from it, but do not turn it into a long textbook chapter. Do not write placeholders such as “teacher explains”, and do not pad the lesson with repeated detail.

${stageCount === 6 ? "Stage 6 must provide one short independent application check with its actual stimulus, observable success criteria, one or two reflection questions, an identity connection and a concrete transferTask." : "Stage 6 must make learners apply the now-taught concept again and make the improvement from the first attempt easy to see. Stage 7 must populate both reflectionPrompt and transferTask in plain English."}
${singlePass ? `
CLASSROOM-READY FIRST DRAFT — plan and check within this response:
1. Work backwards from the objective. ${stageCount === 6 ? "Design Trial 1 and the short independent Integration check with their expected answers first. Identify a likely misconception, what Stage 5 must teach to resolve it, and the observable improvement." : "Design the paired trials and their expected answers first. Identify a likely misconception, what Stage 5 must teach to resolve it, and an observable improvement in Trial 2."}
2. Prepare the complete learner inputs before writing directions. For counted materials (including cards, passages, examples and problems), print the actual items, count them, and make instructions match. Give reused sets a clear name and cite the original stage plus the exact set or entries. Each item must be usable in class as written.
3. Check subject accuracy in context. When a word's grammatical role depends on how it is used, supply a complete sentence for any task requiring a definitive label. For calculations and worked examples, verify the arithmetic, units and expected answer. Put answers and worked methods where they cannot spoil Trial 1.
4. Read Stages 1–4 as a learner. Remove any early reveal of the formal topic, rule, method or answer. Let the same situation carry through Exploration, the single short clue and the collaborative first attempt. Check that Full Illumination teaches the missing idea fully, ${stageCount === 6 ? "that Integration independently checks it, reflects on changed thinking and includes a concrete transfer task" : "that Trial 2 uses it, and that Integration includes reflection and a concrete transfer task"}.
5. Silently walk through each stage as a teacher: can I run it with what is supplied? Check each count, answer, instruction and reference. Fix discrepancies before returning. Return only the requested lesson JSON, without a planning or audit transcript.
` : ""}
`;
}

export function buildHqlsRepairPrompt(
  input: HqlsLessonRequest,
  lesson: GeneratedHqlsLesson,
  validation: HqlsValidationResult,
) {
  const stageCount = lesson.stages.length === 6 ? 6 : 7;
  return `
Before returning, verify every promised learner-facing item across all ${stageCount === 6 ? "six" : "seven"} stages, including reused sets and dependent answers. Repair missing inputs with their actual content, not placeholders or instructions for the teacher to create them.
The draft below failed deterministic HQLS fidelity validation. Repair only what is necessary while keeping the lesson context and useful content intact.

CONTEXT:
Subject: ${input.subject}
Topic: ${input.topic}
Class: ${input.classLevel}
Age: ${input.ageRange}
Duration: ${input.durationMinutes} minutes
Objective: ${input.objective}

VALIDATION FAILURES:
${validation.violations.map((item) => `- ${item.code}: ${item.message}`).join("\n")}

DRAFT JSON:
${JSON.stringify(lesson)}

Return the full corrected ${stageCount === 6 ? "six" : "seven"}-stage lesson in very simple plain English. Never move Full Illumination before Trial 1. Preserve this exact flow: Awakening = vivid curiosity/meaning scenario with one central question; Exploration = 3–5 oral crude-thinking questions with no correction or product; Micro-Illumination = one short clue, default to no additional questions, at most one necessary non-repetitive question, then Trial 1 immediately; Trial 1 = a concrete collaborative first attempt with 2–4 clear outputs, expected struggle and explicit "teacher must not" guardrails. Keep the formal topic name hidden through Stage 4. Stage 5 is the reveal and must contain a proper teacher-ready lesson note with clear explanation, key ideas/vocabulary or process, application, correct summary and common mistakes corrected. ${stageCount === 6 ? "Stage 6 Integration (Demonstration, Reflection & Transfer): experience = one short, self-contained independent application question or practical demonstration with the actual learner stimulus plus a brief identity connection; learnerActions = each learner independently solves, explains or demonstrates; evidenceToNotice = correct response or observable success criteria and the likely learning gap; respondsToFirstAttempt = how this check exposes improvement since Stage 4; reflectionPrompt = one or two concise changed-thinking questions; transferTask = one meaningful feasible real-life assignment, with all required inputs supplied. Do not rerun the full first task or organise a second group trial. Put the teacher-only expected answer in Stage 5 teachingContent or evidenceToNotice, never in the learner-facing question. If time is short, use a single oral or written exit response and one reflection question, then give the transfer assignment. Preserve age and accessibility." : "Stage 6 should revisit the same first-attempt material and show obvious improvement. Stage 7 must include age-appropriate reflection questions (one or two brief oral questions for younger primary; normally 3–5 for older learners), an identity connection and a distinct real-life assignment/application."}
`;
}

export function buildStageRegenerationPrompt(args: {
  lesson: GeneratedHqlsLesson;
  targetStage: HqlsStageContent;
  action: HqlsStageAction;
  lessonContext: string;
  compactContext?: boolean;
}) {
  const stageCount = args.lesson.stages.length === 6 ? 6 : 7;
  const definition = hqlsStageDefinition(args.targetStage.stageNumber, args.targetStage.stageKey);
  const actionInstruction =
    definition.index === 3
      ? `${ACTION_INSTRUCTIONS[args.action]} Replace this stage with only the tiny clue needed for the existing Trial 1: one or two short teacher sentences with no formal topic name, definition, rule, answer or assigned activity. default to no additional questions: teacherPrompts = []; include at most one short guiding question if genuinely required and not a repetition of the clue. learnerActions may be empty or listening/noticing/thinking only. Do not include even future instructions to work in pairs, write, solve, sort, complete or produce; those belong to Stage 4. Keep teacher-only restraints in guideGuardrails.`
      : definition.index === 5
      ? `${ACTION_INSTRUCTIONS[args.action]} Stage 5 is normal lesson mode: do not reintroduce discovery, anti-lecture, anti-note, mandatory learner-participation, Trial-1-repair or Guide/Hero restrictions. Preserve focused, accurate conventional teaching with enough connected explanation to carry the lesson seriously, written in simple plain English.`
      : ACTION_INSTRUCTIONS[args.action];

  const continuity = args.compactContext
    ? JSON.stringify({
        ...args.lesson,
        stages: args.lesson.stages.filter((stage) => {
          const number = stage.stageNumber;
          const target = args.targetStage.stageNumber;
          // Keep the adjacent stages, the opening scenario for early stages,
          // and the teaching/reattempt sequence used to correct the first trial.
          return number !== target && (
            Math.abs(number - target) === 1 ||
            (number === 1 && target <= 4) ||
            (number >= 4 && number <= stageCount && target >= 4)
          );
        }),
      })
    : JSON.stringify(args.lesson);

  return `
Revise ONLY Stage ${definition.index} — ${definition.title} of the HQLS lesson below.
Action requested: ${actionInstruction}

Stage purpose: ${definition.purpose}
Stage rule: ${definition.nonNegotiable}

LESSON CONTEXT:
${args.lessonContext}

CURRENT LESSON CONTEXT JSON (use it only to preserve continuity):
${continuity}
${args.compactContext ? "Only relevant stages are shown. Preserve existing references to omitted stages and never infer that an omitted stage is missing." : ""}

CURRENT TARGET STAGE JSON:
${JSON.stringify(args.targetStage)}

Before returning, count and supply every prepared item promised by this stage and ensure references to earlier or later stages remain accurate. Preserve existing referenced material unless the requested revision requires a change.

Apply the learning-level guidance in the lesson context to the replacement. For early years use play, concrete materials and short oral/gestural responses, not formal written outputs. For tertiary learners preserve disciplinary depth, evidence and autonomy. Do not remove or reorder stages.

Return only one stage object with stageNumber ${definition.index} and stageKey "${definition.key}". Do not rewrite any other stage. Write the stage in very simple plain English with short teacher actions. For Stages 1–4 keep the formal topic name hidden. If the target is Stage 1, use one vivid scenario/headline/image/object/story or real-life situation and one central provocative question; no definition, task or solution. If the target is Stage 2, continue from the same situation and ask 3–5 short oral questions that reveal crude thinking, meanings, reasons and life connections; no correction, formal group task or product. If the target is Stage 3, give one short clue and default to no additional questions; use at most one truly necessary non-repetitive guiding question, with no answer, categories, worked method or separate learner activity; move directly into Trial 1. If the target is Stage 4, give pairs or small teams a concrete challenge with 2–4 clear outputs, state the expected struggle, and include explicit guardrails saying what the teacher must not do. If the target is Stage 5, teachingContent must reveal/name the topic and provide a proper teacher-ready lesson note: clear explanation, key ideas/vocabulary or process, useful example/application, correct summary and common mistakes corrected. ${stageCount === 6 ? "Stage 6 Integration (Demonstration, Reflection & Transfer): experience = one short, self-contained independent application question or practical demonstration with the actual learner stimulus plus a brief identity connection; learnerActions = each learner independently solves, explains or demonstrates; evidenceToNotice = correct response or observable success criteria and the likely learning gap; respondsToFirstAttempt = how this check exposes improvement since Stage 4; reflectionPrompt = one or two concise changed-thinking questions; transferTask = one meaningful feasible real-life assignment, with all required inputs supplied. Do not rerun the full first task or organise a second group trial. Put the teacher-only expected answer in Stage 5 teachingContent or evidenceToNotice, never in the learner-facing question. If time is short, use a single oral or written exit response and one reflection question, then give the transfer assignment. Preserve age and accessibility." : "Stage 6 should revisit the same first-attempt material or a very close equivalent and make improvement visible. Stage 7 should keep an age-appropriate set of reflection questions (one or two oral questions may suit early years), an identity connection and a concrete real-life assignment/application."}
`;
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function readString(record: Record<string, unknown>, key: string) {
  const value = record[key];
  if (typeof value !== "string") {
    throw new Error(`${key} must be a string.`);
  }
  return value.trim();
}

function readOptionalString(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" ? value.trim() : "";
}

function readStringArray(record: Record<string, unknown>, key: string) {
  const value = record[key];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`${key} must be an array of strings.`);
  }
  return value.map((item) => item.trim()).filter(Boolean);
}

export function parseHqlsStageContent(
  value: unknown,
  expectedIndex?: number,
): HqlsStageContent {
  const record = asRecord(value, "HQLS stage");
  const rawNumber = record.stageNumber;
  if (!Number.isInteger(rawNumber) || Number(rawNumber) < 1 || Number(rawNumber) > 7) {
    throw new Error("stageNumber must be an integer from 1 to 7.");
  }
  const stageNumber = Number(rawNumber) as HqlsStageContent["stageNumber"];
  if (expectedIndex && stageNumber !== expectedIndex) {
    throw new Error(`Expected HQLS stage ${expectedIndex}, received stage ${stageNumber}.`);
  }

  const stageKey = readString(record, "stageKey") as HqlsStageKey;
  const definition = hqlsStageDefinition(stageNumber, stageKey);

  return {
    stageNumber,
    stageKey,
    title: readString(record, "title") || definition.title,
    purpose: readString(record, "purpose") || definition.purpose,
    experience: readString(record, "experience"),
    teacherPrompts: readStringArray(record, "teacherPrompts"),
    learnerActions: readStringArray(record, "learnerActions"),
    guideGuardrails: readStringArray(record, "guideGuardrails"),
    evidenceToNotice: readStringArray(record, "evidenceToNotice"),
    productiveStruggle: readString(record, "productiveStruggle"),
    teachingContent: readString(record, "teachingContent"),
    respondsToFirstAttempt: readString(record, "respondsToFirstAttempt"),
    reflectionPrompt: readOptionalString(record, "reflectionPrompt"),
    transferTask: readString(record, "transferTask"),
  };
}

export function parseGeneratedHqlsLesson(value: unknown, expectedStageCount?: 6 | 7): GeneratedHqlsLesson {
  const record = asRecord(value, "Generated HQLS lesson");
  if (!Array.isArray(record.stages) || !isCompleteHqlsStageCount(record.stages.length) || (expectedStageCount && record.stages.length !== expectedStageCount)) {
    throw new Error(`A generated HQLS lesson must contain the complete ${expectedStageCount ?? "six- or seven-"} stage sequence.`);
  }
  const definitions = hqlsStageDefinitions(record.stages.length);

  return {
    title: readString(record, "title"),
    lessonIntent: readString(record, "lessonIntent"),
    stages: record.stages.map((stage, index) => {
      const parsed = parseHqlsStageContent(stage, index + 1);
      if (parsed.stageKey !== definitions[index].key) throw new Error("HQLS stage key does not match the lesson format.");
      return parsed;
    }),
  };
}

function includesAny(text: string, patterns: RegExp[]) {
  return patterns.some((pattern) => pattern.test(text));
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function studentFacingStageText(stage: HqlsStageContent) {
  // A standalone restraint addressed to the teacher is not an instruction
  // delivered to learners. Keep positive clauses and quoted teacher speech.
  return [stage.experience, ...stage.teacherPrompts, ...stage.learnerActions]
    .flatMap((text) => text.split(/[.!?;\n]+/))
    .filter((clause) => !/^\s*(?:teacher\s*:\s*)?(?:do not|don't|never)\s+(?:announce|mention|name|reveal|teach|define|explain|work|discuss|collaborate|write|solve|calculate|design|produce|create|complete|prepare|present|submit|fill)\b/i.test(clause))
    .join(" ");
}


function topicRevealCandidates(topic?: string) {
  const cleanTopic = topic?.trim().replace(/\s+/g, " ");
  if (!cleanTopic || cleanTopic.length < 3) return [];

  const candidates = new Set<string>([cleanTopic]);
  const colonParts = cleanTopic
    .split(":")
    .map((item) => item.trim())
    .filter(Boolean);
  if (colonParts.length > 1) candidates.add(colonParts[colonParts.length - 1]);

  const genericPrefixes = [
    /^vocabulary development\s*[-:]?\s*/i,
    /^words? associated with\s+/i,
    /^introduction to\s+/i,
    /^meaning of\s+/i,
    /^concept of\s+/i,
    /^study of\s+/i,
    /^revision of\s+/i,
    /^lesson on\s+/i,
  ];

  for (const value of [...candidates]) {
    let stripped = value;
    for (const prefix of genericPrefixes) {
      stripped = stripped.replace(prefix, "").trim();
    }
    if (stripped.length >= 3) candidates.add(stripped);

    const associated = value.match(/\bassociated with\s+(.+)$/i)?.[1]?.trim();
    if (associated && associated.length >= 3) candidates.add(associated);
  }

  return [...candidates]
    .filter((value) => value.length >= 3)
    .sort((a, b) => b.length - a.length);
}

function topicIsExplicitlyRevealed(stage: HqlsStageContent, topic?: string) {
  const studentText = studentFacingStageText(stage);
  if (
    includesAny(studentText, [
      /\btoday(?:['’]s)?[\s,]+(?:the\s+)?(?:lesson\s+)?topic\s+(?:is|will be)\b/i,
      /\bwe (?:are|will be) (?:learning|studying) (?:about )?the (?:topic|concept) of\b/i,
      /this (?:idea|concept|topic|lesson) is (?:called|known as)/i,
      /the (?:idea|concept|topic) is called/i,
    ])
  ) {
    return true;
  }

  // Topic words can occur naturally in clues, source text and examples.
  // Require announcement, definition, or a standalone learner-facing label.
  const lines = [stage.experience, ...stage.teacherPrompts, ...stage.learnerActions]
    .flatMap((text) => text.split("\n"));
  return topicRevealCandidates(topic).some((candidate) => {
    const name = escapeRegExp(candidate);
    const naming = new RegExp(
      "\\b(?:we (?:are|will be) (?:learning|studying)(?: about)?|(?:do not|don't|never) (?:reveal|announce|name))\\s+[\"'“‘]?" +
        name + "(?![\\w-])|\\b" + name + "\\s+is defined as\\b",
      "i",
    );
    const label = new RegExp(
      "^\\s*(?:#{1,6}\\s*|(?:topic|lesson topic)\\s*:\\s*)?[\"'“‘]?" +
        name + "[\"'”’]?[.!]?\\s*$",
      "i",
    );
    return naming.test(studentText) || lines.some((line) => label.test(line));
  });
}

export function validateHqlsLesson(
  lesson: GeneratedHqlsLesson,
  topic?: string,
  checkAllStageMaterials = false,
): HqlsValidationResult {
  const violations: HqlsViolation[] = [];
  const evidence: string[] = [];
  const perStage = new Map<HqlsStageKey, string[]>();
  const definitions = hqlsStageDefinitions(lesson.stages.length);
  definitions.forEach((stage) => perStage.set(stage.key, []));

  function fail(stageKey: HqlsStageKey, code: string, message: string) {
    violations.push({ code, stageKey, message });
    perStage.get(stageKey)?.push(message);
  }

  lesson.stages.forEach((stage, index) => {
    const definition = definitions[index];
    if (stage.stageNumber !== definition.index || stage.stageKey !== definition.key) {
      fail(
        definition.key,
        "stage_order_mismatch",
        `Stage ${definition.index} must remain ${definition.title} in constitutional order.`,
      );
    }

    if (stage.stageNumber === 5) {
      if (!stage.teachingContent.trim()) {
        fail(
          definition.key,
          "full_illumination_teaching_missing",
          "Full Illumination must contain the actual normal lesson teaching content.",
        );
      }
      return;
    }

    if (!stage.experience || (stage.stageNumber !== 3 && stage.learnerActions.length === 0)) {
      fail(
        definition.key,
        "learner_activity_missing",
        stage.stageNumber === 3
          ? "Micro-Illumination must contain the tiny clue the teacher gives or shows."
          : `${definition.title} must make learner activity visible.`,
      );
    }
    if (stage.stageNumber !== 3 && stage.guideGuardrails.length === 0) {
      fail(
        definition.key,
        "guide_guardrail_missing",
        `${definition.title} must include explicit Guide Guardrails that protect learner ownership.`,
      );
    }
    if (stage.stageNumber !== 3 && stage.evidenceToNotice.length === 0) {
      fail(
        definition.key,
        "observable_evidence_missing",
        `${definition.title} must tell the Guide what learner evidence to notice.`,
      );
    }
    if (stage.teachingContent.length > 0) {
      fail(
        definition.key,
        "teaching_content_outside_full_illumination",
        `${definition.title} may not contain full teaching content; Full Illumination is the teaching stage.`,
      );
    }
  });

  const awakening = lesson.stages[0];
  const awakeningText = [awakening.experience, ...awakening.teacherPrompts].join(" ");
  if (
    awakening.teacherPrompts.length > 1 ||
    includesAny([awakening.experience, ...awakening.learnerActions].join(" "), [
      /\b(?:students|learners)\s+(?:will\s+|should\s+)?(?:list|draw|solve|calculate|draft|complete|produce)\b/i,
      /\b(?:work|discuss)\s+in\s+(?:pairs|groups)\b/i,
    ]) ||
    awakening.teacherPrompts.some((prompt) =>
      /^(?:in\s+(?:pairs|groups),?\s+)?(?:list|draw|solve|calculate|draft|complete|produce)\b/i.test(prompt.trim()),
    )
  ) {
    fail(
      "awakening",
      "awakening_becomes_task",
      "Awakening needs one curiosity hook, at most one open question and no assigned task or solution. Explore existing ideas in Stage 2.",
    );
  }
  if (
    includesAny(awakeningText, [
      /today we are learning/i,
      /is defined as/i,
      /the formula is/i,
      /the rule is/i,
      /copy (?:this|the) note/i,
    ])
  ) {
    fail(
      "awakening",
      "awakening_starts_with_content_dump",
      "Awakening appears to begin with explanation, definition, rule or notes instead of curiosity/tension.",
    );
  }
  evidence.push(
    "Awakening is checked for problem-first entry, no assigned task and absence of premature teaching; mystery quality is governed by the HQLS generation contract rather than brittle keyword matching.",
  );

  const exploration = lesson.stages[1];
  const explorationText = [exploration.experience, ...exploration.teacherPrompts].join(" ");
  const explorationDirections = [exploration.experience, ...exploration.learnerActions].join(" ");
  if (
    exploration.teacherPrompts.length > 5 ||
    includesAny(explorationDirections, [
      /\b(?:students|learners)\s+(?:will\s+|should\s+)?(?:list|write|draw|solve|calculate|draft|design|complete|produce|compare)\b/i,
      /\b(?:work|discuss)\s+in\s+(?:pairs|groups)\b/i,
    ]) ||
    exploration.teacherPrompts.some((prompt) =>
      /^(?:in\s+(?:pairs|groups),?\s+)?(?:list|write|draw|solve|calculate|draft|design|complete|produce|compare)\b/i.test(prompt.trim()),
    )
  ) {
    fail(
      "exploration",
      "exploration_becomes_task",
      "Exploration may ask several short oral questions, but it must not assign group work, written work, a formal comparison, a solution or a product. Save the first real task for Trial 1.",
    );
  }
  if (
    includesAny(explorationText, [
      /that(?:'s| is) wrong/i,
      /incorrect answer/i,
      /the correct answer/i,
      /let me correct/i,
    ])
  ) {
    fail(
      "exploration",
      "exploration_corrects_too_early",
      "Exploration must permit crude or wrong thinking without premature correction.",
    );
  }
  evidence.push(
    "Exploration is structurally checked as an oral crude-thinking stage with no correction, product or group task; the quality of its critical-thinking questions is governed by the generation contract rather than keyword matching.",
  );

  const micro = lesson.stages[2];
  const microText = studentFacingStageText(micro);
  if (
    includesAny(microText, [
      /is defined as/i,
      /the formula is/i,
      /the rule is/i,
      /this (?:idea|concept) is called/i,
      /the correct answer is/i,
      /therefore the answer is/i,
    ])
  ) {
    fail(
      "micro_illumination",
      "micro_illumination_becomes_full_solution",
      "Micro-Illumination may add a small clue or orientation, but it must not define the concept, state the rule/formula or give the solution.",
    );
  }
  const microActivityText = studentFacingStageText(micro);
  if (
    includesAny(microActivityText, [
      /\b(?:work|discuss|collaborate)\s+in\s+(?:pairs|groups|teams)\b/i,
      /\bin\s+(?:pairs|groups|teams),?\s+(?:write|solve|calculate|design|produce|create|complete|prepare|present)\b/i,
      /\b(?:students|learners)\s+(?:will\s+|should\s+|must\s+)?(?:write|solve|calculate|design|produce|create|complete|prepare|present)\b/i,
      /\b(?:complete|fill in)\s+(?:the\s+)?(?:worksheet|table|chart|task|exercise)\b/i,
      /\b(?:submit|produce|prepare|present)\s+(?:a|an|the|their)\s+(?:response|answer|report|poster|solution|design|presentation|product)\b/i,
    ])
  ) {
    fail(
      "micro_illumination",
      "micro_illumination_becomes_task",
      "Micro-Illumination may give brief orientation, guiding questions and light learner thinking, but it must not become a formal pair/group, written, problem-solving or product task before Trial 1.",
    );
  }
  evidence.push(
    "Micro-Illumination remains non-blocking on question count: the prompt prefers one short clue and no redundant questions, while deterministic fidelity only blocks premature solutions or a separate formal task.",
  );

  if (checkAllStageMaterials) {
    for (const issue of checkPromisedMaterials(lesson)) {
      const stage = definitions[issue.stageNumber - 1];
      if (stage && issue.category === "task_integrity") {
        fail(stage.key, issue.stageNumber === 4 ? "trial_first_materials_missing" : "stage_materials_missing", issue.correction);
      }
    }
  }

  const trialFirst = lesson.stages[3];
  const firstAttemptText = [trialFirst.experience, ...trialFirst.teacherPrompts, ...trialFirst.learnerActions].join(" ");
  if (
    !includesAny(firstAttemptText, [/\b(?:pairs?|teams?|groups?|partners?)\b/i]) ||
    !includesAny(firstAttemptText, [/\b(?:each|every|both|share|discuss|agree\w*|joint|together|contribut\w*|take turns|members?)\b/i]) ||
    !includesAny(firstAttemptText, [/\b(?:shared|joint|group|team|together|collaborat\w*|agree\w*|consensus)\b/i])
  ) {
    fail(
      "trial_first",
      "trial_first_lacks_teamwork",
      "Trial 1 must give pairs or small teams one shared first attempt with a contribution from every learner.",
    );
  }
  if (trialFirst.productiveStruggle.length < 20) {
    fail(
      "trial_first",
      "trial_first_has_no_productive_struggle",
      "Trial 1 must state the productive struggle expected from learners.",
    );
  }
  evidence.push(
    "Trial 1 is structurally checked for pairs/small-team collaboration, contribution from learners, one shared response and explicit productive struggle; the intellectual quality of the challenge and justification is governed by the generation contract rather than keyword matching.",
  );

  const preIlluminationStages = lesson.stages.slice(0, 4);
  for (const stage of preIlluminationStages) {
    if (topicIsExplicitlyRevealed(stage, topic)) {
      fail(
        stage.stageKey,
        "pre_illumination_topic_revealed",
        "Remove the explicit topic announcement, topic label or definition from this stage. Keep the useful scenario, clue or task, and reveal and teach the topic in Full Illumination.",
      );
    }
  }
  evidence.push(
    "Stages 1–4 are checked as Curiosity & Meaning → Crude Thinking → Minimal Clarity → First Attempt, with the formal topic concealed until Full Illumination.",
  );
  evidence.push(
    "Trial 1 is checked for collaborative first-attempt structure before normal full teaching begins.",
  );

  const illumination = lesson.stages[4];
  if (illumination.teachingContent.trim()) {
    evidence.push(
      "Full Illumination contains teaching content and is intentionally exempt from HQLS teaching-style validation; normal conventional teaching is allowed without prompt-count, learner-ownership, anti-lecture, anti-note or Trial-1-response constraints.",
    );
  }

  if (lesson.stages.length === 7) {
  const trialSecond = lesson.stages[5];
  if (
    trialSecond.learnerActions.length === 0 ||
    trialSecond.evidenceToNotice.length === 0 ||
    trialSecond.respondsToFirstAttempt.trim().length < 20
  ) {
    fail(
      "trial_second",
      "trial_second_has_no_genuine_reattempt",
      "Trial 2 must return to the first attempt, require learner re-application and make the improvement observable.",
    );
  }
  evidence.push(
    "Trial 2 is checked for learner re-application after Full Illumination.",
  );

  }

  const integration = lesson.stages[lesson.stages.length - 1];
  if (lesson.stages.length === 6 && (integration.respondsToFirstAttempt.trim().length < 20 || !integration.learnerActions.length || !integration.evidenceToNotice.length)) {
    fail("integration", "integration_demonstration_missing", "Integration needs one brief independent application of the taught objective, observable evidence and an explicit link to improvement from the first attempt.");
  }
  if (integration.experience.trim().length < 20) {
    fail(
      "integration",
      "integration_identity_connection_missing",
      "Integration must include a short identity connection showing what learners are becoming able to understand, do or contribute because of the lesson.",
    );
  }
  if (integration.reflectionPrompt.length < 20) {
    fail(
      "integration",
      "integration_reflection_missing",
      "Integration must contain an explicit prompt for learners to reflect on how their thinking, understanding or approach changed.",
    );
  }
  if (integration.transferTask.length < 20) {
    fail(
      "integration",
      "integration_transfer_missing",
      "Integration needs a substantive real-life, future or new-context transfer task/question.",
    );
  }
  evidence.push(
    "Integration is checked through dedicated reflectionPrompt and transferTask fields.",
  );

  const stageValidation = Object.fromEntries(
    definitions.map((stage) => {
      const stageViolations = perStage.get(stage.key) ?? [];
      return [
        stage.key,
        { passed: stageViolations.length === 0, violations: stageViolations },
      ];
    }),
  ) as Record<HqlsStageKey, HqlsStageValidation>;

  return {
    passed: violations.length === 0,
    score: Math.max(0, 100 - violations.length * 12),
    violations,
    evidence,
    stageValidation,
  };
}

export function isHqlsMaterialViolation(issue: { code: string }) {
  return issue.code === "trial_first_materials_missing" || issue.code === "stage_materials_missing";
}

export function toLessonStageInputs(
  lesson: GeneratedHqlsLesson,
  validation: HqlsValidationResult,
) {
  return lesson.stages.map((stage) => ({
    index: stage.stageNumber,
    key: stage.stageKey,
    content: stage as unknown as Record<string, unknown>,
    validation: validation.stageValidation[stage.stageKey] as unknown as Record<
      string,
      unknown
    >,
  }));
}

export function lessonContextSummary(args: {
  subject: string;
  classLevel: string;
  topic: string;
  objective: string;
  ageRange?: string | null;
  durationMinutes?: number | null;
  previousLearning?: string;
  teacherInstructions?: string;
  classContext?: string;
  stageCount?: 6 | 7;
}) {
  return [
    `Subject: ${args.subject}`,
    `Class: ${args.classLevel}`,
    `Topic: ${args.topic}`,
    `Objective: ${args.objective}`,
    `Age: ${args.ageRange || "Not provided"}`,
    `Stated prior learning: ${args.previousLearning?.trim() || "Not supplied; do not assume advanced prerequisites"}`,
    `Teacher instructions: ${args.teacherInstructions?.trim() || "Not supplied"}`,
    `Class context: ${args.classContext?.trim() || "Not supplied"}`,
    `Duration: ${args.durationMinutes ? `${args.durationMinutes} minutes` : "Not provided"}`,
    `App suggested pacing: ${JSON.stringify(hqlsStageTimings(args.durationMinutes, args.stageCount))}. Do not duplicate classroom minute allocations in stage prose.`,
    learningLevelGuidance(args.classLevel, args.ageRange ?? "", args.stageCount),
  ].join("\n");
}
