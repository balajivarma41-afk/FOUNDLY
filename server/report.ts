import { Timestamp } from 'firebase-admin/firestore';
import type { CaseFile } from '../src/types/foundly.ts';
import type { IntakeRequest } from './schemas.ts';
import { ApiError, digest, PUBLICATION_VERSION } from './security.ts';

export type CaseDocument = Omit<CaseFile, 'id' | 'createdAt' | 'updatedAt'> & {
  publicationVersion: number;
  createdAt: Timestamp;
  updatedAt?: Timestamp;
};

const categoryLabels: Record<IntakeRequest['category'], string> = {
  Bags: 'bag', Wallets: 'wallet', Electronics: 'electronic item', Keys: 'keys',
  Documents: 'document', Drinkware: 'drinkware', Eyewear: 'eyewear',
  Umbrellas: 'umbrella', Accessories: 'accessory',
};
const colors = new Set([
  'black', 'white', 'gray', 'grey', 'silver', 'red', 'orange', 'yellow', 'green',
  'blue', 'navy', 'teal', 'purple', 'pink', 'brown', 'beige', 'tan', 'gold', 'clear',
]);
const materials = new Set(['leather', 'canvas', 'cotton', 'nylon', 'silicone', 'plastic', 'metal', 'glass', 'wood']);

export function makePublicCase(input: IntakeRequest, ownerUid: string, now: Timestamp): CaseDocument {
  const title = (input.type === 'found' ? 'Found ' : 'Lost ') + categoryLabels[input.category];
  const safeColors = [...new Set(input.colors.map((color) => color.toLowerCase()))]
    .filter((color) => colors.has(color)).sort();
  const material = input.material.toLowerCase();
  return {
    publicationVersion: PUBLICATION_VERSION,
    caseNumber: 'CASE-' + digest(input.caseId).slice(0, 10).toUpperCase(),
    type: input.type,
    ownerUid,
    visibility: 'public',
    status: 'open',
    title,
    description: safeColors.length > 0 ? 'Reported colors: ' + safeColors.join(', ') + '.' : 'Public item summary.',
    category: input.category,
    colors: safeColors,
    brand: '',
    material: materials.has(material) ? material : '',
    imageUrls: [],
    sensitiveFlag: input.sensitiveFlag || input.images.length > 0 || input.category === 'Documents',
    publicAttributes: {},
    location: {
      lat: Math.round(input.location.lat * 20) / 20,
      lng: Math.round(input.location.lng * 20) / 20,
      address: 'Approximate area',
      radiusMeters: 5_000,
    },
    language: input.language,
    timestamp: new Date(input.timestamp).toISOString().slice(0, 10) + 'T00:00:00.000Z',
    createdAt: now,
  };
}

export function serializeCase(id: string, doc: CaseDocument): CaseFile {
  const { createdAt, updatedAt, ...summary } = doc;
  return { ...summary, id, createdAt: createdAt.toDate().toISOString(),
    ...(updatedAt ? { updatedAt: updatedAt.toDate().toISOString() } : {}) };
}

export const MAX_IMAGE_BYTES = 1_000_000;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const png = (bytes: Buffer) => bytes.subarray(0, 8).equals(PNG_SIGNATURE);
const jpeg = (bytes: Buffer) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff &&
  bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9;
const webp = (bytes: Buffer) => bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
  bytes.subarray(8, 12).toString('ascii') === 'WEBP' && bytes.readUInt32LE(4) + 8 === bytes.length;

export function validImageBytes(bytes: Buffer, mime: string) {
  if (bytes.length < 12 || bytes.length > MAX_IMAGE_BYTES) return false;
  if (mime === 'image/png') return png(bytes);
  if (mime === 'image/jpeg') return jpeg(bytes);
  return mime === 'image/webp' && webp(bytes);
}

export function parseImage(input: string): { bytes: Buffer; mime: string } {
  const parsed = input.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!parsed) throw new ApiError(400, 'Choose a JPEG, PNG or WebP image.');
  const [, mime, encoded] = parsed;
  const bytes = Buffer.from(encoded, 'base64');
  if (!validImageBytes(bytes, mime) || bytes.toString('base64') !== encoded) {
    throw new ApiError(400, 'The photo must contain valid image bytes and be under 1 MB.');
  }
  return { bytes, mime };
}
