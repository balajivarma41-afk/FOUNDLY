export function parseJsonObject<T extends object>(
  raw: string | undefined,
  fallback: T
): T {
  if (!raw) return fallback;
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
  try {
    const value: unknown = JSON.parse(cleaned);
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as T)
      : fallback;
  } catch {
    return fallback;
  }
}
