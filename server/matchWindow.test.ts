import assert from 'node:assert/strict';
import test from 'node:test';
import { matchWindow } from './matchWindow.ts';

const campus = { lat: 37.85, lng: -122.25, address: 'Approximate area', radiusMeters: 5_000 };
const timestamp = '2024-04-15T00:00:00.000Z';

test('candidate dates depend on whether the source report is lost or found', () => {
  const lost = matchWindow({ type: 'lost', timestamp, location: campus })!;
  const found = matchWindow({ type: 'found', timestamp, location: campus })!;
  assert.equal(lost.minTimestamp, timestamp);
  assert.equal(lost.maxTimestamp, '2024-05-15T00:00:00.000Z');
  assert.equal(found.minTimestamp, '2024-03-16T00:00:00.000Z');
  assert.equal(found.maxTimestamp, timestamp);
  assert.ok(lost.minLat < 37.75 && lost.maxLat > 37.95);
  const [[minLng, maxLng]] = lost.longitudeRanges;
  assert.ok(minLng < -122.35 && maxLng > -122.15);
});

test('the candidate region covers both sides of the antimeridian and the poles', () => {
  const east = matchWindow({ type: 'lost', timestamp, location: { ...campus, lat: 0, lng: 179.95 } })!;
  const west = matchWindow({ type: 'lost', timestamp, location: { ...campus, lat: 0, lng: -179.95 } })!;
  for (const window of [east, west]) {
    const points = [-179.99, 179.99];
    assert.equal(window.longitudeRanges.length, 2);
    for (const point of points) {
      assert.ok(window.longitudeRanges.some(([min, max]) => min <= point && point <= max));
    }
  }
  const polar = matchWindow({ type: 'found', timestamp, location: { ...campus, lat: 89.95, lng: 0 } })!;
  assert.deepEqual(polar.longitudeRanges, [[-180, 180]]);
  assert.equal(polar.maxLat, 90);
});
