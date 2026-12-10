import type { MatchScores } from '../types/foundly.ts';

const EARTH_RADIUS_METERS = 6371000;

/**
 * Great-circle distance between two WGS84 coordinates in meters.
 */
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
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

/**
 * Cosine similarity between two numeric vectors, normalized to 0..100.
 */
export function cosineSimilarityScore(vecA: number[], vecB: number[]): number {
  if (!vecA.length || !vecB.length || vecA.length !== vecB.length) {
    return 0;
  }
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
  // Embedding cosine values for related texts typically fall in [0.25, 1.0]
  const clamped = Math.max(0, Math.min(1, cos));
  return Math.round(clamped * 100);
}

/**
 * Time score based on gap between lost timestamp and found timestamp.
 * Found time must be on or after lost time (allowing 15 minutes of user estimate slack),
 * within a 30-day window.
 */
export function computeTimeScore(lostIso: string, foundIso: string): number {
  const lostMs = new Date(lostIso).getTime();
  const foundMs = new Date(foundIso).getTime();
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) return 50;

  const diffHours = (foundMs - lostMs) / (1000 * 60 * 60);
  // Found more than 15 minutes before it was reported lost -> implausible
  if (diffHours < -0.25) return 0;
  const nonNegHours = Math.max(0, diffHours);
  const maxHours = 30 * 24;
  if (nonNegHours > maxHours) return 0;

  if (nonNegHours <= 2) return 100;
  if (nonNegHours <= 12) return 92;
  if (nonNegHours <= 24) return 85;
  if (nonNegHours <= 72) return 72;
  // Smooth decay from 72h to 720h (30 days)
  const ratio = (nonNegHours - 72) / (maxHours - 72);
  return Math.max(15, Math.round(72 - ratio * 57));
}

/**
 * Location score combining haversine distance and combined search radius.
 */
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

/**
 * Weighted multi-signal overall match score:
 * overall = 0.35*visual + 0.25*semantic + 0.10*time + 0.15*location + 0.15*plausibility
 */
export function computeOverallMatchScore(
  signals: Omit<MatchScores, 'overall'>
): MatchScores {
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  const visual = clamp(signals.visual);
  const semantic = clamp(signals.semantic);
  const time = clamp(signals.time);
  const location = clamp(signals.location);
  const plausibility = clamp(signals.plausibility);

  const overall = Math.round(
    0.35 * visual +
      0.25 * semantic +
      0.1 * time +
      0.15 * location +
      0.15 * plausibility
  );

  return { visual, semantic, time, location, plausibility, overall };
}

export function classifyMatchTier(overall: number): 'match' | 'possible' | 'unlikely' {
  if (overall >= 70) return 'match';
  if (overall >= 50) return 'possible';
  return 'unlikely';
}

/**
 * Lightweight lexical overlap helper used as a deterministic baseline alongside Gemini embeddings.
 */
export function computeTokenOverlapScore(textA: string, textB: string): number {
  const tokenize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2)
    );
  const setA = tokenize(textA);
  const setB = tokenize(textB);
  if (setA.size === 0 || setB.size === 0) return 0;
  let overlap = 0;
  for (const w of setA) {
    if (setB.has(w)) overlap++;
  }
  const union = new Set([...setA, ...setB]).size;
  return Math.round((overlap / union) * 100);
}
