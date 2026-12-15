// Only keys consumed by the reward engine may enter LearningEvent JSON.
export function progressPayload(input: Record<string, string | number | boolean> = {}) {
  const result: Record<string, string | number | boolean> = {};
  for (const key of ['lessonId', 'step', 'worldId', 'activityId']) {
    const value = input[key];
    if (typeof value === 'string' && /^[\w.:-]{1,128}$/.test(value)) result[key] = value;
    else if (typeof value === 'number' && Number.isSafeInteger(value)) result[key] = value;
  }
  for (const key of ['chapter', 'score', 'page', 'section', 'story']) {
    const value = input[key];
    if (typeof value === 'number' && Number.isFinite(value)) result[key] = value;
    else if (typeof value === 'string' && /^\d{1,6}$/.test(value)) result[key] = Number(value);
  }
  if (typeof input.correct === 'boolean') result.correct = input.correct;
  return result;
}
