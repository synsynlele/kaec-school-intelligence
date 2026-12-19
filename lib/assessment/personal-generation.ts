import { configuredOpenAIModel, generateOpenAIJson } from "@/lib/ai/openai";
import {
  ASSESSMENT_ENGINE_VERSION,
  ASSESSMENT_JSON_SCHEMA,
  ASSESSMENT_PROMPT_VERSION,
  buildAssessmentPrompt,
  buildAssessmentSystemInstruction,
  parseGeneratedAssessment,
  validateAssessment,
  type AssessmentItemCounts,
  type AssessmentRequest,
} from "@/lib/assessment/engine";

const kinds = ["objective", "subjective", "critical_thinking", "project"] as const;

export function parsePersonalAssessmentInput(raw: unknown): AssessmentRequest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Assessment context is required.");
  }
  const data = raw as Record<string, unknown>;
  function field(key: string, max: number) {
    const value = data[key];
    if (typeof value !== "string" || !value.trim() || value.length > max) {
      throw new Error("Invalid assessment field: " + key);
    }
    return value.trim();
  }
  const mode = kinds.find((kind) => kind === data.assessmentMode);
  const assessmentMode = data.assessmentMode === "mixed" ? "mixed" : mode;
  if (!assessmentMode) throw new Error("Select an assessment mode.");
  const totalItems = data.totalItems;
  if (typeof totalItems !== "number" || !Number.isInteger(totalItems) || totalItems < 1 || totalItems > 20) {
    throw new Error("Choose between 1 and 20 items for a personal draft.");
  }
  const rawCounts = data.itemCounts;
  const counts = rawCounts && typeof rawCounts === "object" && !Array.isArray(rawCounts)
    ? rawCounts as Record<string, unknown>
    : {};
  const itemCounts: AssessmentItemCounts = { objective: 0, subjective: 0, critical_thinking: 0, project: 0 };
  if (assessmentMode === "mixed") {
    for (const kind of kinds) {
      const count = counts[kind] ?? 0;
      if (typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > totalItems) {
        throw new Error("Invalid mixed assessment item count.");
      }
      itemCounts[kind] = count;
    }
    if (Object.values(itemCounts).reduce((a, b) => a + b, 0) !== totalItems) {
      throw new Error("Mixed assessment counts must add up to the total items.");
    }
  } else {
    itemCounts[assessmentMode] = totalItems;
  }
  return {
    workspaceId: "personal",
    subjectId: null,
    subject: field("subject", 120),
    classId: null,
    classLevel: field("classLevel", 80),
    ageRange: field("ageRange", 80),
    title: field("title", 200),
    topic: field("topic", 200),
    objective: field("objective", 600),
    assessmentMode,
    totalItems,
    totalMarks: null,
    durationMinutes: null,
    sourceLessonId: null,
    sourceLessonIds: [],
    resourceIds: [],
    purpose: "",
    teacherInstructions: "",
    itemCounts,
  };
}

/** Internal adapter: an authenticated caller must reserve usage before invoking it. */
export async function generatePersonalAssessment(raw: unknown) {
  const input = parsePersonalAssessmentInput(raw);
  const model = configuredOpenAIModel();
  const result = await generateOpenAIJson<unknown>({
    systemInstruction: buildAssessmentSystemInstruction(),
    parts: [{ text: buildAssessmentPrompt(input, "", []) }],
    responseSchema: ASSESSMENT_JSON_SCHEMA,
    schemaName: "ksi_personal_assessment",
    model,
    maxOutputTokens: 7000,
  });
  const assessment = parseGeneratedAssessment(result.data);
  const validation = validateAssessment(assessment, input);
  if (!validation.passed) {
    throw new Error("The draft did not pass KAEC assessment validation.");
  }
  return { assessment, validation, model, engineVersion: ASSESSMENT_ENGINE_VERSION, promptVersion: ASSESSMENT_PROMPT_VERSION };
}
