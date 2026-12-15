// Old readers may submit custom worry text. Keep chapter and completion data.
export function withoutWorryClouds(state: Record<string, unknown>) {
  const safe = { ...state };
  delete safe.st_storm;
  return safe;
}

// Convert arbitrary legacy JSON to a page completion map for parent reports.
export function parentReadingState(state: Record<string, unknown> | null) {
  if (!state) return null;
  const read: Record<string, number> = {};
  if (state.read && typeof state.read === "object" && !Array.isArray(state.read)) {
    for (const [key, value] of Object.entries(state.read)) {
      if (/^\d{1,5}$/.test(key) && (value === 1 || value === true)) read[key] = 1;
    }
  }
  return { read };
}
