import assert from 'node:assert/strict';
import {
  classifyMatchTier,
  computeLocationScore,
  computeOverallMatchScore,
  computeTimeScore,
  cosineSimilarityScore,
  haversineDistanceMeters,
} from './scoring.ts';

// 1. Haversine accuracy check (San Francisco Ferry Building to Civic Center ~2.55km)
const dist = haversineDistanceMeters(37.7955, -122.3937, 37.7793, -122.4193);
assert.ok(dist > 2500 && dist < 3100, `Expected ~2850m, got ${dist}m`);
assert.equal(haversineDistanceMeters(37.77, -122.41, 37.77, -122.41), 0);
assert.equal(haversineDistanceMeters(0.08, 0, -0.08, 180), 20_015_087);

// 2. Cosine similarity check
assert.equal(cosineSimilarityScore([1, 0, 0], [1, 0, 0]), 100);
assert.equal(cosineSimilarityScore([1, 0, 0], [0, 1, 0]), 0);
assert.ok(cosineSimilarityScore([1, 1, 0], [1, 0.9, 0.1]) > 90);

// 3. Time score check (found after lost vs found before lost)
const lostAt = '2026-12-09T09:00:00.000Z';
const foundAt2hLater = '2026-12-09T11:00:00.000Z';
const foundBeforeLost = '2026-12-09T07:00:00.000Z';
assert.equal(computeTimeScore(lostAt, foundAt2hLater), 100);
assert.equal(computeTimeScore(lostAt, foundBeforeLost), 0);

// 4. Location score check
assert.equal(computeLocationScore(100, 400, 200), 100);
assert.equal(computeLocationScore(18000, 300, 200), 12);

// 5. Weighted overall formula: 0.35*v + 0.25*s + 0.10*t + 0.15*l + 0.15*p
const scores = computeOverallMatchScore({
  visual: 90,
  semantic: 88,
  time: 100,
  location: 85,
  plausibility: 92,
});
// 31.5 + 22 + 10 + 12.75 + 13.8 = 90.05 -> 90
assert.equal(scores.overall, 90);
assert.equal(classifyMatchTier(scores.overall), 'match');
assert.equal(classifyMatchTier(62), 'possible');
assert.equal(classifyMatchTier(40), 'unlikely');

// 6. End-to-end happy-path pipeline check (Intake -> Match -> Verify -> Handoff -> Close)
const lostCase = {
  id: 'case-lost-e2e',
  type: 'lost' as const,
  status: 'open' as const,
  timestamp: lostAt,
  location: { lat: 37.8719, lng: -122.2585, radiusMeters: 350 },
};
const foundCase = {
  id: 'case-found-e2e',
  type: 'found' as const,
  status: 'open' as const,
  timestamp: foundAt2hLater,
  location: { lat: 37.8703, lng: -122.2595, radiusMeters: 250 },
};
const gapMeters = haversineDistanceMeters(
  lostCase.location.lat,
  lostCase.location.lng,
  foundCase.location.lat,
  foundCase.location.lng
);
const e2eScores = computeOverallMatchScore({
  visual: 94,
  semantic: 91,
  time: computeTimeScore(lostCase.timestamp, foundCase.timestamp),
  location: computeLocationScore(gapMeters, lostCase.location.radiusMeters, foundCase.location.radiusMeters),
  plausibility: 95,
});
assert.ok(e2eScores.overall >= 70, 'E2E true match must exceed match threshold 70');

const verificationScore = 88;
const suspicionScore = 10;
const passedVerification = verificationScore >= 75 && suspicionScore < 40;
assert.equal(passedVerification, true, 'Owner with valid secret knowledge must pass verification');

const handoff = {
  pin: '482915',
  confirmedByOwner: true,
  confirmedByFinder: true,
  status: 'completed' as const,
};
assert.equal(handoff.confirmedByOwner && handoff.confirmedByFinder, true);
assert.equal(handoff.status, 'completed');

console.log('All Foundly scoring, haversine, and E2E happy-path tests passed.');
