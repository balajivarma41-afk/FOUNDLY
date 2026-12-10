const EARTH_RADIUS_METERS = 6371000;

export interface CloudMatchScores {
  visual: number;
  semantic: number;
  time: number;
  location: number;
  plausibility: number;
  overall: number;
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const clamped = Math.min(1, a);
  const c = 2 * Math.atan2(Math.sqrt(clamped), Math.sqrt(1 - clamped));
  return Math.round(EARTH_RADIUS_METERS * c);
}

export function cosineSimilarityScore(vecA: number[], vecB: number[]): number {
  if (!vecA.length || !vecB.length || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  const cos = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.round(Math.max(0, Math.min(1, cos)) * 100);
}

export function computeTimeScore(lostIso: string, foundIso: string): number {
  const lostMs = new Date(lostIso).getTime();
  const foundMs = new Date(foundIso).getTime();
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) return 50;
  const diffHours = (foundMs - lostMs) / (1000 * 60 * 60);
  if (diffHours < -0.25) return 0;
  const nonNegHours = Math.max(0, diffHours);
  const maxHours = 30 * 24;
  if (nonNegHours > maxHours) return 0;
  if (nonNegHours <= 2) return 100;
  if (nonNegHours <= 12) return 92;
  if (nonNegHours <= 24) return 85;
  if (nonNegHours <= 72) return 72;
  const ratio = (nonNegHours - 72) / (maxHours - 72);
  return Math.max(15, Math.round(72 - ratio * 57));
}

export function computeLocationScore(
  distanceMeters: number,
  lostRadiusMeters: number,
  foundRadiusMeters = 250
): number {
  const effectiveRadius = Math.max(150, lostRadiusMeters + foundRadiusMeters);
  if (distanceMeters <= effectiveRadius * 0.5) return 100;
  if (distanceMeters <= effectiveRadius) return 90;
  if (distanceMeters <= effectiveRadius * 2) return 75;
  if (distanceMeters <= 5000) return 58;
  if (distanceMeters <= 15000) return 38;
  return 12;
}

export function computeOverallMatchScore(
  signals: Omit<CloudMatchScores, 'overall'>
): CloudMatchScores {
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  const visual = clamp(signals.visual);
  const semantic = clamp(signals.semantic);
  const time = clamp(signals.time);
  const location = clamp(signals.location);
  const plausibility = clamp(signals.plausibility);
  const overall = Math.round(
    0.35 * visual + 0.25 * semantic + 0.1 * time + 0.15 * location + 0.15 * plausibility
  );
  return { visual, semantic, time, location, plausibility, overall };
}
