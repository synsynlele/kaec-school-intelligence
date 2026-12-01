/** Suggested pacing, not a claim about classroom time actually spent. */
const WEIGHTS = [5, 10, 3, 20, 27, 17, 8] as const;
const INTEGRATION_WEIGHTS = [5, 8, 4, 13, 45, 15] as const;
export function hqlsStageTimings(durationMinutes: number | null | undefined, stageCount: 6 | 7 = 7) {
  if (!durationMinutes || !Number.isFinite(durationMinutes) || durationMinutes < stageCount) return null;
  const total = Math.round(durationMinutes);
  const remaining = total - stageCount;
  const weights = stageCount === 6 ? INTEGRATION_WEIGHTS.map(weight => weight - 1) : WEIGHTS;
  const sum = weights.reduce<number>((total, weight) => total + weight, 0);
  const raw = weights.map((weight) => remaining * weight / sum);
  const minutes = raw.map((value) => 1 + Math.floor(value));
  const order = raw.map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  const remainder = total - minutes.reduce((sum, value) => sum + value, 0);
  for (let i = 0; i < remainder; i++) minutes[order[i].index]++;
  let elapsed = 0;
  return minutes.map((value, index) => {
    const startMinute = elapsed;
    elapsed += value;
    return { stageNumber: index + 1, minutes: value, startMinute, endMinute: elapsed };
  });
}
export function hqlsTimingLabel(durationMinutes: number | null | undefined, stageNumber: number, stageCount: 6 | 7 = 7) {
  const timing = hqlsStageTimings(durationMinutes, stageCount)?.[stageNumber - 1];
  return timing ? `Suggested: ${timing.minutes} min · ${timing.startMinute}–${timing.endMinute} min` : "Timing not specified";
}

export function hqlsPacingNotes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    return record.kind === "hqls_pacing_notes" && Array.isArray(record.notes)
      ? record.notes.filter((note): note is string => typeof note === "string") : [];
  });
}
