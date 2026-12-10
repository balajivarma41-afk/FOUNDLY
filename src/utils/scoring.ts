export {
  computeLocationScore,
  computeOverallMatchScore,
  computeTimeScore,
  cosineSimilarityScore,
  haversineDistanceMeters,
} from '../../functions/scoring.ts';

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
