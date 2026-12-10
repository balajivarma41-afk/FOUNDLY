import assert from 'node:assert/strict';
import test from 'node:test';
import { Timestamp } from 'firebase-admin/firestore';
import { makePublicCase, parseImage, serializeCase } from './report.ts';
import { intakeSchema } from './schemas.ts';

const input = {
  caseId: 'report-fixture',
  type: 'found',
  title: 'Private test name',
  description: 'Private test notes containing a verification answer.',
  language: 'en',
  category: 'Bags',
  colors: ['Navy', 'navy', 'private label'],
  brand: 'Private brand field',
  material: 'canvas',
  location: { lat: 37.8721, lng: -122.2581, address: 'Private test address', radiusMeters: 100 },
  holdingLocation: 'private holding location',
  timestamp: '2024-01-01T20:35:00-08:00',
  images: [],
  privateClues: ['Private answer field'],
};
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aU/8AAAAASUVORK5CYII=';

test('the public report is a projection of coarse and allowlisted attributes', () => {
  const report = makePublicCase(intakeSchema.parse({ ...input, images: [png] }), 'owner', Timestamp.fromMillis(10));
  const payload = serializeCase(input.caseId, report);
  assert.equal(payload.publicationVersion, 2);
  assert.equal(payload.title, 'Found bag');
  assert.deepEqual(payload.colors, ['navy']);
  assert.equal(payload.material, 'canvas');
  assert.equal(payload.timestamp, '2024-01-02T00:00:00.000Z');
  assert.equal(payload.sensitiveFlag, true);
  assert.deepEqual(payload.imageUrls, []);
  assert.deepEqual(payload.location, {
    lat: 37.85, lng: -122.25, address: 'Approximate area', radiusMeters: 5000,
  });
  assert.doesNotMatch(JSON.stringify(payload), /[Pp]rivate (test|answer|brand|holding|label)|photoPaths|privateClues/);
});

test('report validation requires private evidence for found items and bounds the exact pin', () => {
  assert.equal(intakeSchema.safeParse(input).success, true);
  assert.equal(intakeSchema.safeParse({ ...input, privateClues: [] }).success, false);
  assert.equal(intakeSchema.safeParse({ ...input, type: 'lost', privateClues: [] }).success, true);
  assert.equal(intakeSchema.safeParse({ ...input, location: { ...input.location, lat: 90.1 } }).success, false);
});

test('photo validation checks the declared type against the image bytes', () => {
  assert.equal(parseImage(png).mime, 'image/png');
  assert.throws(() => parseImage(png.replace('image/png', 'image/jpeg')), { status: 400 });
});
