import { z } from 'zod';

export const previewSchema = z.object({
  title: z.string().max(160).optional().default(''),
  description: z.string().max(2000).optional().default(''),
  language: z.enum(['en', 'hi', 'te']).optional().default('en'),
  imageDataUrl: z.string().max(4_000_000).optional(),
});

export const intakeSchema = z.object({
  caseId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  type: z.enum(['lost', 'found']),
  title: z.string().min(2).max(140),
  description: z.string().min(3).max(2000),
  language: z.enum(['en', 'hi', 'te']).default('en'),
  imageDataUrl: z.string().max(4_000_000).optional(),
  privateClues: z.array(z.string().max(240)).max(8).optional(),
});

export const matchRequestSchema = z.object({
  sourceCase: z.object({
    id: z.string(),
    type: z.enum(['lost', 'found']),
    title: z.string(),
    description: z.string(),
    translatedDescriptionEN: z.string().optional(),
    category: z.string(),
    colors: z.array(z.string()).default([]),
    brand: z.string().default(''),
    timestamp: z.string(),
    location: z.object({
      lat: z.number(),
      lng: z.number(),
      address: z.string(),
      radiusMeters: z.number(),
    }),
  }),
  candidates: z
    .array(
      z.object({
        id: z.string(),
        type: z.enum(['lost', 'found']),
        ownerUid: z.string(),
        title: z.string(),
        description: z.string(),
        translatedDescriptionEN: z.string().optional(),
        category: z.string(),
        colors: z.array(z.string()).default([]),
        brand: z.string().default(''),
        timestamp: z.string(),
        location: z.object({
          lat: z.number(),
          lng: z.number(),
          address: z.string(),
          radiusMeters: z.number(),
        }),
      })
    )
    .max(12),
});

// NOTE: verifyStartSchema deliberately NEVER accepts secrets from the client!
export const verifyStartSchema = z.object({
  matchId: z.string().min(1).max(128),
  foundCaseId: z.string().min(1).max(128),
  foundTitle: z.string().min(1).max(160),
  foundPublicSummary: z.string().max(1500),
  lostReportDescription: z.string().max(2000),
});

export const verifySubmitSchema = z.object({
  verificationId: z.string().min(1).max(128),
  answers: z.array(z.string().trim().min(1).max(500)).min(1).max(5),
});

const verificationQuestionSchema = z.object({
  id: z.string().min(1),
  q: z.string().min(1),
  type: z.enum(['mcq', 'text', 'trap_check', 'open_detail']),
  options: z.array(z.string()).optional(),
  expectedAnswer: z.string().min(1),
  isTrap: z.boolean(),
});
export type StoredVerificationQuestion = z.infer<typeof verificationQuestionSchema>;
export const verificationQuestionsSchema = z.array(verificationQuestionSchema).min(1);

export const verificationGradeSchema = z.object({
  overallScore: z.number(),
  suspicionScore: z.number(),
  perQuestionScore: z.array(z.number()).optional(),
  claimantMessage: z.string().optional(),
});

export const chatSchema = z.object({
  mode: z.enum(['mediator', 'detective']).default('detective'),
  context: z.string().max(2500).optional().default(''),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'model']),
        text: z.string().max(2000),
      })
    )
    .max(20)
    .default([]),
  message: z.string().min(1).max(1500),
});

export const translateSchema = z.object({
  text: z.string().min(1).max(2000),
  targetLanguage: z.enum(['en', 'hi', 'te']),
});

export const searchGroundingSchema = z.object({
  query: z.string().min(2).max(500),
  cityOrCampus: z.string().max(160).optional().default('Campus & Downtown Transit Corridor'),
});

export const semanticSearchSchema = z.object({
  query: z.string().min(2).max(400),
  cases: z
    .array(
      z.object({
        id: z.string(),
        text: z.string().max(1200),
      })
    )
    .max(60),
});

export const preventionTipsSchema = z.object({
  statsSummary: z.string().min(5).max(3000),
});
