import { z } from 'zod';

export const categories = [
  'Bags', 'Wallets', 'Electronics', 'Keys', 'Documents',
  'Drinkware', 'Eyewear', 'Umbrellas', 'Accessories',
] as const;

const id = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
const language = z.enum(['en', 'hi', 'te']);
const optionalText = (max: number) => z.string().trim().max(max).optional().default('');

export const intakeSchema = z.strictObject({
  caseId: id,
  type: z.enum(['lost', 'found']),
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().min(4).max(2000),
  language: language.default('en'),
  category: z.enum(categories),
  brand: optionalText(80),
  material: optionalText(80),
  colors: z.array(z.string().trim().min(1).max(24)).max(6).default([]),
  location: z.strictObject({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    address: z.string().trim().min(2).max(240),
    radiusMeters: z.number().min(50).max(50_000),
  }),
  holdingLocation: z.string().trim().max(128).optional().default(''),
  timestamp: z.iso.datetime({ offset: true }).refine(
    (value) => Date.parse(value) >= 0 && Date.parse(value) < Date.now() + 300_000,
    'Expected a report time in the past.',
  ),
  images: z.array(z.string().max(1_400_000)).max(4).default([]),
  privateClues: z.array(z.string().trim().min(4).max(240)).max(8).default([]),
  sensitiveFlag: z.boolean().default(false),
}).refine((input) => input.type !== 'found' || input.privateClues.length > 0, {
  path: ['privateClues'], message: 'Enter one private verification answer for a found item.',
});

export type IntakeRequest = z.infer<typeof intakeSchema>;

export const caseSchema = z.strictObject({ caseId: id });
export const casePhotoSchema = z.strictObject({ caseId: id, index: z.number().int().min(0).max(3) });
export const matchSchema = z.strictObject({ matchId: id });
export const verifySubmitSchema = z.strictObject({
  verificationId: id,
  answers: z.tuple([z.string().trim().min(1).max(240)]),
  requestId: id.optional(),
});
export const handoffReadSchema = z.strictObject({ handoffId: id });
export const handoffConfirmSchema = z.strictObject({
  handoffId: id,
  credential: optionalText(260),
});

export const handoffResolveSchema = z.strictObject({
  handoffId: id,
  disposition: z.enum(['return-to-matching', 'mark-completed']),
});

export const chatSchema = z.strictObject({
  mode: z.enum(['mediator', 'detective']).default('detective'),
  history: z.array(z.strictObject({
    role: z.enum(['user', 'model']),
    text: z.string().max(800),
  })).max(12).default([]),
  message: z.string().trim().min(1).max(1000),
});

export const translateSchema = z.strictObject({
  text: z.string().trim().min(1).max(2000),
  targetLanguage: language,
});

export const searchGroundingSchema = z.strictObject({
  query: z.string().trim().min(2).max(500),
  cityOrCampus: optionalText(160),
});

export const semanticSearchSchema = z.object({ query: z.string().trim().min(2).max(400) });

export const preventionTipsSchema = z.strictObject({
  statsSummary: z.string().trim().min(5).max(3000),
});
