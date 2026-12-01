export type LearningLevel = "early_years" | "primary" | "secondary" | "tertiary" | "unspecified";

export const LEARNING_LEVEL_GUIDANCE_VERSION = "LEARNING_LEVEL_v1.1";

export function resolveLearningLevel(className: string, ageRange = ""): LearningLevel {
  const name = className.toLowerCase().replace(/[_–—-]/g, " ").replace(/\s+/g, " ").trim();
  const ages = ageRange.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (/\b(?:nursery|kindergarten|reception|preschool|pre school|early years|creche|crèche|kg\s*\d*)\b/.test(name)) return "early_years";
  if (/\b(?:university|undergraduate|postgraduate|polytechnic|college of education|hnd|nd|nce|bsc|msc|phd)\b|\b(?:hnd|nd|nce)\s*[1-3]\b|\b[1-9]00\s*(?:level|lvl)\b|\blevel\s*[1-9]00\b/.test(name)) return "tertiary";
  if (/\bprimary(?:\s*[1-6])?\b|\bbasic\s*[1-6]\b|\bgrade\s*[1-6]\b/.test(name)) return "primary";
  if (/\byear\s*[1-6]\b/.test(name) && ages.length && ages.every((age) => age >= 4 && age <= 12)) return "primary";
  if (/\b(?:jss|sss|ss)\s*[1-3]\b|\b(?:junior|senior)\s*(?:secondary|school)\b|\bsecondary\b|\bgrade\s*(?:[7-9]|1[0-3])\b|\bbasic\s*[7-9]\b/.test(name)) return "secondary";
  if (/\byear\s*(?:[7-9]|1[0-3])\b/.test(name) && ages.length && ages.every((age) => age >= 10 && age <= 18)) return "secondary";
  // Age alone can guide child accessibility, never imply university enrolment.
  if (ages.length && ages.every((age) => age >= 2 && age < 6)) return "early_years";
  if (ages.length && ages.every((age) => age >= 6 && age <= 11)) return "primary";
  if (ages.length && ages.every((age) => age >= 12 && age <= 18)) return "secondary";
  return "unspecified";
}

export function primaryTaskBand(className: string, ageRange = ""): "younger_primary" | "older_primary" | null {
  if (resolveLearningLevel(className, ageRange) !== "primary") return null;
  const ages = ageRange.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (ages.length) return Math.min(...ages) <= 8 ? "younger_primary" : "older_primary";
  return /\b(?:primary|basic|grade|year)\s*[1-3]\b/i.test(className) ? "younger_primary" : "older_primary";
}

export function teacherUsabilityGuidance(className: string, ageRange = "") {
  const band = primaryTaskBand(className, ageRange);
  const primary = band === "younger_primary" ? `YOUNGER PRIMARY TASK DESIGN:
Use familiar real-life situations such as sharing objects, classroom routines, toys, plants or simple shopping; do not assume all children have the same home experiences. Start with one manageable action or decision and a small concrete set. Give one short direction at a time; showing, pointing, moving objects, drawing or a short oral explanation may demonstrate understanding without a written report. A partner may move objects while the other checks, then swap; do not stack multiple roles and products. Use one or two brief oral reflection questions. A long booked session needs varied hands-on episodes and movement/rest transitions, not a prolonged lecture or extra task complexity.
For introductory addition/subtraction with no stated advanced prerequisites: use known starting amounts, one change and a result to find, with small numbers (within ten as a starting design choice, unless the supplied curriculum specifies otherwise). Do not make two changes plus an unknown starting number the default first struggle. Use missing-start or multi-step problems only when the requested objective and stated prior learning support them; preserve an explicitly requested advanced objective with suitable scaffolds rather than silently replacing it. Do not require simultaneous number sentences, reverse reasoning, a new problem, a group presentation and lengthy reflection to demonstrate one basic concept. Teach one idea clearly and let the second attempt show improvement.`
    : band === "older_primary" ? `OLDER PRIMARY TASK DESIGN:
Use concrete or pictorial entry points before more abstract reasoning. Match number ranges, operations, text length, independence and response demands to the curriculum and stated prior learning. Increase the number of steps gradually; multi-step or missing-information tasks need relevant prerequisites and clear supports. Keep partner roles and shared outputs manageable. Use a brief explanation or practical evidence rather than a formal report when it meets the objective.` : "";
  return `TEACHER USABILITY STANDARD:
Write clear, everyday teacher directions while retaining accurate subject terms and disciplinary depth. Make the actual words/story/example/material available; do not write vague instructions such as 'facilitate an engaging scenario'. A teacher must see what to say/show, what learners do, what to notice and the brief support cue. Use one action per sentence and avoid repeating the same instruction across fields. Separate teacher preparation from learner directions. Quantify ordinary physical resources simply ('Give each pair ten counters and one plate'); do not enumerate ten identical stones as ten separate written material entries. Keep all genuinely needed texts, cards, data and examples complete.
Match challenge to prerequisite knowledge and the requested objective, not age alone or the desire to create suspense. Do not manufacture struggle through confusing language, hidden prerequisites, missing materials or too many simultaneous demands. Assessment language, reading load, response mode and number of steps must test the intended concept rather than unrelated literacy or memory. Keep requested item counts/marks intact. For older and tertiary learners, clear language must preserve advanced reasoning and subject depth.
${primary}`;
}

export function learningLevelGuidance(className: string, ageRange = "", stageCount: 6 | 7 = 7) {
  const level = resolveLearningLevel(className, ageRange);
  const guidance: Record<LearningLevel, string> = {
    early_years: "EARLY YEARS / NURSERY: Use play, familiar objects, short stories, movement, songs, demonstration and oral/gestural responses. Do not assume independent reading or writing. Keep each episode brief; use a movement/rest transition if a long session was requested, rather than prolonged seated work. Preserve all seven HQLS stages in a compact sequence: wonder, oral existing ideas, tiny clue, adult-supported paired/shared exploration, short explicit teaching, another attempt, simple oral reflection/transfer. Collaboration can be two children taking turns with objects; do not demand paragraphs, posters or formal group reports. Give complete safe materials and adult setup. Assess through showing, pointing, sorting objects, speaking or making; subjective responses can be oral, critical thinking can be a simple justified choice, and a project can be a small practical creation. If objective items are requested, retain the required four choices but make them concrete named objects or teacher-read options, not an independent reading test. Record observed responses and the support provided; do not infer diagnoses or developmental delay from age alone.",
    primary: "PRIMARY: Start with concrete familiar cases and examples; progress toward simple explanations and independent reasoning. Match reading load to the actual class and stated literacy needs. Use short clear instructions, manageable paired/group roles, small practical tasks and brief written or oral responses where appropriate. Assess understanding rather than handwriting or reading speed unless these are the intended objectives. Supply all task material and clear marking evidence. Younger primary learners may show or explain orally; older learners can produce longer reasoned work. Intervention should name a feasible scaffold and a measurable classroom check.",
    secondary: "SECONDARY: Use subject-accurate concepts, meaningful local or wider-world cases, collaborative reasoning in Trial 1, explicit substantial teaching, and a second attempt with individual evidence. Match junior/senior difficulty to the specified class, curriculum and prerequisites. Assess application, explanation, analysis and projects alongside recall; align marks and task load with the actual duration. Separate observations from inferred needs and connect interventions to evidence of improved understanding.",
    tertiary: "TERTIARY / UNIVERSITY: Use the stated discipline, programme level, prerequisites and learning objective, not generic secondary worksheets or merely longer prose. Build authentic cases, data interpretation, competing explanations, design choices, research critique or professional applications where the discipline needs them. Trial 1 remains a collaborative attempt; teaching can address advanced theory/methods; Trial 2 requires justified independent transfer. Supply usable cases/data and appropriate rubrics; assess reasoning, evidence, disciplinary methods and limitations. Do not invent research sources, statistics, quotations or citations: use authorised supplied sources, or label a constructed teaching case as fictional. Distinguish undergraduate from postgraduate demands when specified. Do not infantilise adult learners. Retain diagnosis evidence/uncertainty and human approval; do not assume adult reports or parent actions are shared with parents. Where parent action is not appropriate, state that explicitly in the required field and refer to learner-authorised support without inventing consent.",
    unspecified: "LEVEL NOT ESTABLISHED: Use the explicit class, age, prerequisites, learner needs and teacher-provided context. Do not assume JSS/SS, a Nigerian examination syllabus, or university enrolment from adulthood alone. Do not invent an age or programme. Keep language and response modes accessible to the information actually supplied; if the curriculum or level is unclear, state the limitation and ask the teacher to provide it before relying on specialised expectations.",
  };
  const levelText = stageCount === 6 ? guidance[level]
    .replace("all seven HQLS stages", "all six HQLS stages")
    .replace("another attempt, simple oral reflection/transfer", "brief independent showing or pointing with oral reflection/transfer")
    .replace("a second attempt with individual evidence", "a brief independent Integration demonstration with reflection and real-life application")
    .replace("Trial 2 requires justified independent transfer", "Integration includes a short justified independent demonstration and transfer") : guidance[level];
  const usability = stageCount === 6 ? teacherUsabilityGuidance(className, ageRange).replace("let the second attempt show improvement", "use the brief independent Integration check to show improvement") : teacherUsabilityGuidance(className, ageRange);
  return `LEARNING LEVEL GUIDANCE (${LEARNING_LEVEL_GUIDANCE_VERSION}; ${level})\n${levelText}\n${usability}\nThese are task-design adaptations, not new HQLS stages or permission changes. Keep the requested objective, supplied curriculum and existing validation/human-review rules. Treat observed difficulty as evidence to investigate, not proof of a hidden condition. A level label is not a certification of suitability.`;
}
