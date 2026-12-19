import { configuredOpenAIModel, generateOpenAIJson } from "@/lib/ai/openai";
import { requireObservableObjective } from "@/lib/hqls/quality";
import {
  HQLS_INTEGRATION_LESSON_JSON_SCHEMA,
  HQLS_INTEGRATION_ENGINE_VERSION,
  HQLS_INTEGRATION_PROMPT_VERSION,
  buildHqlsGenerationPrompt,
  buildHqlsGenerationSystemInstruction,
  parseGeneratedHqlsLesson,
  validateHqlsLesson,
  isHqlsMaterialViolation,
  type HqlsLessonRequest,
} from "@/lib/hqls/engine";

/** Pure input boundary: no school identifiers, files or learner records. */
export function personalHqlsInput(raw: unknown): HqlsLessonRequest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Lesson context is required.");
  const data = raw as Record<string, unknown>;
  function field(key: string, max: number) {
    const value = data[key];
    if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error("Invalid " + key);
    return value.trim();
  }
  const durationMinutes = data.durationMinutes;
  if (typeof durationMinutes !== "number" || !Number.isInteger(durationMinutes) || durationMinutes < 10 || durationMinutes > 240) throw new Error("Invalid lesson duration.");
  return {
    workspaceId: "personal",
    subjectId: null,
    classId: null,
    subject: field("subject", 120),
    classLevel: field("classLevel", 80),
    ageRange: field("ageRange", 80),
    topic: field("topic", 200),
    objective: requireObservableObjective(field("objective", 600)),
    durationMinutes,
    previousLearning: "",
    availableResources: "",
    classContext: "",
    teacherInstructions: "",
    resourceIds: [],
  };
}

/** Internal adapter only. Caller must authenticate, authorize and reserve quota first. */
export async function generatePersonalHqls(input: HqlsLessonRequest) {
  const model = configuredOpenAIModel();
  const generated = await generateOpenAIJson<unknown>({
    systemInstruction: buildHqlsGenerationSystemInstruction(6),
    parts: [{ text: buildHqlsGenerationPrompt(input, [], true, 6) }],
    responseSchema: HQLS_INTEGRATION_LESSON_JSON_SCHEMA,
    schemaName: "ksi_hqls_lesson",
    model,
    promptCacheKey: "ksi-personal-hqls-" + HQLS_INTEGRATION_PROMPT_VERSION,
    promptCacheTtl: "30m",
    textVerbosity: "low",
    maxOutputTokens: 8000,
  });
  const parsed = parseGeneratedHqlsLesson(generated.data, 6);
  const lesson = { ...parsed, stages: parsed.stages.map(stage => stage.stageNumber === 1 ? { ...stage, teacherPrompts: stage.teacherPrompts.slice(0, 1) } : stage) };
  const validation = validateHqlsLesson(lesson, input.topic, true);
  if (validation.violations.some(issue => !isHqlsMaterialViolation(issue))) throw new Error("Lesson did not meet HQLS fidelity.");
  return { lesson, validation, engineVersion: HQLS_INTEGRATION_ENGINE_VERSION, promptVersion: HQLS_INTEGRATION_PROMPT_VERSION, model };
}
