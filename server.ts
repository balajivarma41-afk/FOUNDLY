import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import {
  DETECTIVE_SYSTEM_PROMPT,
  GRADING_SCHEMA,
  INTAKE_RESPONSE_SCHEMA,
  INTERROGATION_QUESTIONS_SCHEMA,
  MEDIATOR_CHAT_SYSTEM_PROMPT,
  PLAUSIBILITY_SCHEMA,
  PREVENTION_TIPS_SCHEMA,
  VISUAL_COMPARE_SCHEMA,
} from './functions/prompts.ts';
import {
  classifyMatchTier,
  computeLocationScore,
  computeOverallMatchScore,
  computeTimeScore,
  computeTokenOverlapScore,
  cosineSimilarityScore,
  haversineDistanceMeters,
} from './src/utils/scoring.ts';

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_EMAIL = (process.env.FOUNDLY_ADMIN_EMAIL || 'balajivarma41@gmail.com').toLowerCase();

// Load Firebase projectId for verifying Firebase Auth ID tokens (public x509 certs, zero IAM required)
let FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || '';
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsedCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
    if (parsedCfg.projectId) {
      FIREBASE_PROJECT_ID = String(parsedCfg.projectId);
    }
  }
} catch {
  // Ignore if running without local config file
}

// Shared server-side Gemini SDK client with required telemetry header
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// --- Firebase ID Token Verification (RS256 against Google SecureToken x509 certs) ---
interface VerifiedAuthUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

interface AuthenticatedRequest extends Request {
  auth?: VerifiedAuthUser;
}

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (cachedCerts && cachedCerts.expiresAt > Date.now()) {
    return cachedCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase public verification certificates.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  const certs = (await resp.json()) as Record<string, string>;
  cachedCerts = {
    certs,
    expiresAt: Date.now() + Math.max(60, maxAgeSec - 30) * 1000,
  };
  return certs;
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 ? '='.repeat(4 - (normalized.length % 4)) : '';
  return Buffer.from(normalized + pad, 'base64');
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedAuthUser> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed authentication token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported authentication token algorithm.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Authentication token expired.');
  }
  if (!payload.iat || payload.iat > nowSec + 300) {
    throw new Error('Authentication token issued in the future.');
  }
  if (FIREBASE_PROJECT_ID) {
    if (payload.aud !== FIREBASE_PROJECT_ID) {
      throw new Error('Authentication token audience mismatch.');
    }
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
      throw new Error('Authentication token issuer mismatch.');
    }
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Invalid token subject.');
  }

  const certs = await getFirebasePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Unknown signing key for authentication token.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const valid = verifier.verify(cert, base64UrlDecode(sigB64));
  if (!valid) {
    throw new Error('Invalid authentication token signature.');
  }

  const email = typeof payload.email === 'string' ? payload.email : undefined;
  const emailVerified = Boolean(payload.email_verified);
  return {
    uid: payload.sub,
    email,
    emailVerified,
    isAdmin: Boolean(emailVerified && email && email.toLowerCase() === ADMIN_EMAIL),
  };
}

async function attachOptionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        req.auth = await verifyFirebaseIdToken(token);
      } catch {
        // Invalid or expired token: leave req.auth undefined so protected routes return 401
      }
    }
  }
  next();
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
    return;
  }
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!req.auth.isAdmin) {
    res.status(403).json({ error: 'Admin privileges required.' });
    return;
  }
  next();
}

// --- Server-Side Secret-Detail Vault & Fraud Shield Store (Never exposed to client) ---
interface VaultRecord {
  caseId: string;
  secretAttributes: string[];
  embedding: number[];
  sensitiveRegions: string[];
  aiCaption: string;
  createdAt: string;
}

interface StoredVerification {
  id: string;
  matchId: string;
  foundCaseId: string;
  claimantUid: string;
  questions: Array<{
    id: string;
    q: string;
    type: 'mcq' | 'text' | 'trap_check' | 'open_detail';
    options?: string[];
    expectedAnswer: string;
    isTrap: boolean;
  }>;
  attempts: number;
  lockedUntil?: number;
  createdAt: string;
}

interface ServerAuditRecord {
  id: string;
  actorUid: string;
  actorLabel: string;
  eventType: string;
  severity: 'low' | 'medium' | 'high';
  detail: string;
  caseId?: string;
  createdAt: string;
}

const secretVault = new Map<string, VaultRecord>();
const verificationStore = new Map<string, StoredVerification>();
const serverAuditLogs: ServerAuditRecord[] = [];
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

// Server-only vault secrets for optional admin-seeded sample cases (NEVER shipped in browser bundle)
const PRELOADED_SAMPLE_VAULT: Record<string, string[]> = {
  'case-1042': [
    'Small green dinosaur enamel keychain clipped inside front mesh pocket',
    'Yellow spiral-bound Physics 7B lab notebook inside main compartment',
    'Silver aluminum laptop stand folded in rear sleeve',
    'Minor 2cm diagonal abrasion near bottom-right corner seam',
  ],
  'case-1044': [
    'Folded handwritten 2026 transit pass receipt tucked behind cash divider',
    'Light diagonal scratch across lower-left front corner of leather',
    'Three faded campus coffee punch cards inside middle slot',
  ],
  'case-1046': [
    'Tiny cobalt-blue dot sticker placed inside the upper charging lid',
    'Fine scuff mark on the left earbud stem near the microphone vent',
    'Bluetooth pairing name displays as "Maya-Pods-Air"',
  ],
  'case-1047': [
    'Back of key fob has a tiny circular blue parking garage tag #418',
    'Smaller brass key has a filed notch on the bow',
  ],
  'case-1048': [
    'Custom watch face displays altitude & moon phase in amber',
    'Engraved marathon finish date 10/14/25 on rear sensor plate',
  ],
  'case-1049': [
    'Last 4 digits of student ID are 8842',
    'Small gold star foil sticker on back of transit card',
  ],
  'case-1050': [
    'National Park Yosemite sticker on reverse side',
    'Name written in silver Sharpie underneath rubber boot',
  ],
  'case-1051': ['Velcro strap has a sewn-on yellow button'],
  'case-1053': ['Contains gym jump rope and orange climbing chalk bag'],
  'case-1054': ['Purple masking tape label on the charger plug'],
  'case-1059': ['Key serial stamp begins with K-92'],
  'case-1060': ['Inside slide cover has handwritten quadratic formula note in blue ink'],
  'case-1061': ['Flight destination printed on stub is Seattle (SEA)'],
  'case-1062': ['Small chip on the matte rim near the splash guard tab'],
  'case-1064': ['Small hand-mended stitch along the brand tag corner'],
  'case-1067': ['Wrist loop cord has a red reflective bead'],
};

for (const [caseId, secretAttributes] of Object.entries(PRELOADED_SAMPLE_VAULT)) {
  secretVault.set(caseId, {
    caseId,
    secretAttributes,
    embedding: [],
    sensitiveRegions: [],
    aiCaption: '',
    createdAt: new Date().toISOString(),
  });
}

function recordServerAudit(entry: Omit<ServerAuditRecord, 'id' | 'createdAt'>) {
  serverAuditLogs.unshift({
    ...entry,
    id: `srv-audit-${crypto.randomBytes(5).toString('hex')}`,
    createdAt: new Date().toISOString(),
  });
  if (serverAuditLogs.length > 200) {
    serverAuditLogs.length = 200;
  }
}

/**
 * Deterministic defense-in-depth filter ensuring secret vault details or answer keys
 * never leak into client-visible explanations, feedback, or error messages.
 */
export function redactSecretsFromText(text: string, secrets: string[]): string {
  if (!text || !secrets.length) return text;
  let scrubbed = text;
  for (const secret of secrets) {
    const cleanSecret = secret.trim();
    if (!cleanSecret) continue;
    // Redact exact secret phrase
    const escapedExact = cleanSecret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    scrubbed = scrubbed.replace(new RegExp(escapedExact, 'gi'), '[private detail withheld]');

    // Redact distinctive 3-word n-grams & high-entropy identifiers (serials, numbers >= 4 digits)
    const tokens = cleanSecret.split(/\s+/).filter(Boolean);
    for (let i = 0; i <= tokens.length - 3; i++) {
      const trigram = tokens.slice(i, i + 3).join(' ');
      if (trigram.length >= 12) {
        const escapedTri = trigram.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        scrubbed = scrubbed.replace(new RegExp(escapedTri, 'gi'), '[private detail withheld]');
      }
    }
    const idTokens = cleanSecret.match(/[A-Z0-9#/-]{4,}/gi) || [];
    for (const idTok of idTokens) {
      if (/\d/.test(idTok)) {
        const escapedId = idTok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        scrubbed = scrubbed.replace(new RegExp(escapedId, 'gi'), '[redacted]');
      }
    }
  }
  return scrubbed;
}

function checkRateLimit(key: string, maxRequests = 30, windowMs = 60_000): boolean {
  const now = Date.now();
  const bucket = rateLimitBuckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) return false;
  bucket.count += 1;
  return true;
}

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    // Strip markdown code fences if a model accidentally wraps JSON
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    try {
      return JSON.parse(cleaned) as T;
    } catch {
      return fallback;
    }
  }
}

/**
 * Timeout + exponential backoff retry wrapper for Gemini API resilience.
 */
async function withTimeoutAndRetry<T>(
  fn: () => Promise<T>,
  options: { timeoutMs?: number; maxAttempts?: number; baseDelayMs?: number } = {}
): Promise<T> {
  const { timeoutMs = 25_000, maxAttempts = 2, baseDelayMs = 450 } = options;
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          fn(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Gemini API request timed out.')), timeoutMs);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('API_KEY_INVALID') || msg.includes('403') || msg.includes('400') || msg.includes('404')) {
        throw err;
      }
      if (attempt < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt)));
      }
    }
  }
  throw lastError;
}

function getApiErrorStatus(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return { status: 403, message: 'AI service key permission error. Verify GEMINI_API_KEY configuration.' };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return { status: 429, message: 'AI service quota limit reached. Please retry shortly.' };
  }
  if (msg.includes('timed out')) {
    return { status: 504, message: 'AI investigation request timed out. Please retry.' };
  }
  return { status: 500, message: 'Detective AI service encountered an unexpected error. Please retry.' };
}

function parseDataUrlImage(dataUrl?: string): { data: string; mimeType: string } | null {
  if (!dataUrl) return null;
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

async function generateTextEmbedding(text: string): Promise<number[]> {
  try {
    const res = await withTimeoutAndRetry(
      () =>
        ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: text.slice(0, 1800),
        }),
      { timeoutMs: 12_000, maxAttempts: 2 }
    );
    return res.embeddings?.[0]?.values ?? [];
  } catch (err) {
    console.warn('Embedding call failed, falling back to token overlap:', err);
    return [];
  }
}

// --- Zod Validation Schemas ---
const previewSchema = z.object({
  title: z.string().max(160).optional().default(''),
  description: z.string().max(2000).optional().default(''),
  language: z.enum(['en', 'hi', 'te']).optional().default('en'),
  imageDataUrl: z.string().max(4_000_000).optional(),
});

const intakeSchema = z.object({
  caseId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  type: z.enum(['lost', 'found']),
  title: z.string().min(2).max(140),
  description: z.string().min(3).max(2000),
  language: z.enum(['en', 'hi', 'te']).default('en'),
  imageDataUrl: z.string().max(4_000_000).optional(),
  privateClues: z.array(z.string().max(240)).max(8).optional(),
});

const matchRequestSchema = z.object({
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
const verifyStartSchema = z.object({
  matchId: z.string().min(1).max(128),
  foundCaseId: z.string().min(1).max(128),
  foundTitle: z.string().min(1).max(160),
  foundPublicSummary: z.string().max(1500),
  lostReportDescription: z.string().max(2000),
});

const verifySubmitSchema = z.object({
  verificationId: z.string().min(1).max(128),
  answers: z.array(z.string().max(500)).min(1).max(6),
});

const chatSchema = z.object({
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

const translateSchema = z.object({
  text: z.string().min(1).max(2000),
  targetLanguage: z.enum(['en', 'hi', 'te']),
});

const searchGroundingSchema = z.object({
  query: z.string().min(2).max(500),
  cityOrCampus: z.string().max(160).optional().default('Campus & Downtown Transit Corridor'),
});

const semanticSearchSchema = z.object({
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

const preventionTipsSchema = z.object({
  statsSummary: z.string().min(5).max(3000),
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  // Healthcheck endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'foundly-detective',
      version: '1.0.0',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // Security headers, rate limiting, and Firebase ID token parsing for all /api routes
  app.use('/api', attachOptionalAuth, (req: AuthenticatedRequest, res, next) => {
    const rateKey = req.auth?.uid || req.ip || 'local';
    if (!checkRateLimit(rateKey, 60, 60_000)) {
      res.status(429).json({ error: 'Rate limit exceeded. Please wait a moment.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Admin-only Server Audit Log retrieval (verifies Firebase ID token + Admin email)
  app.get('/api/admin/audit-logs', requireAdmin, (_req, res) => {
    res.json({ auditLogs: serverAuditLogs });
  });

  // 1. Low-latency AI Preview while filling the Report Wizard (gemini-3.5-flash-lite)
  app.post('/api/agent/preview', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = previewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid preview request payload.' });
      return;
    }
    try {
      const { title, description, language, imageDataUrl } = parsed.data;
      const img = parseDataUrlImage(imageDataUrl);
      const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
      if (img) parts.push({ inlineData: img });
      parts.push({
        text: `Provide an instant, concise Lost & Found intake preview. Identify category, primary color(s), brand, material, a 1-sentence public summary, and whether personal documents/faces appear sensitive.
Title: ${title}
Description (${language}): ${description}`,
      });

      const response = await withTimeoutAndRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: { parts },
          config: {
            systemInstruction: DETECTIVE_SYSTEM_PROMPT,
            responseMimeType: 'application/json',
            responseSchema: {
              type: INTAKE_RESPONSE_SCHEMA.type,
              properties: {
                category: INTAKE_RESPONSE_SCHEMA.properties.category,
                subcategory: INTAKE_RESPONSE_SCHEMA.properties.subcategory,
                colors: INTAKE_RESPONSE_SCHEMA.properties.colors,
                brand: INTAKE_RESPONSE_SCHEMA.properties.brand,
                material: INTAKE_RESPONSE_SCHEMA.properties.material,
                hasPersonalDocs: INTAKE_RESPONSE_SCHEMA.properties.hasPersonalDocs,
                aiCaption: INTAKE_RESPONSE_SCHEMA.properties.aiCaption,
                translatedDescriptionEN: INTAKE_RESPONSE_SCHEMA.properties.translatedDescriptionEN,
              },
              required: ['category', 'colors', 'brand', 'material', 'hasPersonalDocs', 'aiCaption'],
            },
          },
        })
      );

      res.json({
        modelUsed: 'gemini-3.5-flash-lite',
        preview: safeJsonParse<Record<string, unknown>>(response.text, {}),
      });
    } catch (err) {
      const { status, message } = getApiErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. Full Multimodal Intake + Secret-Detail Vault + Privacy Guard + Embeddings
  app.post('/api/agent/intake', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = intakeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid case intake payload.' });
      return;
    }
    try {
      const { caseId, type, title, description, language, imageDataUrl, privateClues } = parsed.data;
      const img = parseDataUrlImage(imageDataUrl);
      const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
      if (img) parts.push({ inlineData: img });
      parts.push({
        text: `Case Type: ${type.toUpperCase()}
Title: ${title}
Description (lang=${language}): ${description}
Extract PUBLIC attributes safe for listing and SECRET attributes (scratches, stickers, lockscreen wallpaper, bag contents, wear patterns, serial fragments) for the private verification vault. Detect any faces, IDs, or bank cards for Privacy Guard.`,
      });

      const response = await withTimeoutAndRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: {
            systemInstruction: DETECTIVE_SYSTEM_PROMPT,
            responseMimeType: 'application/json',
            responseSchema: INTAKE_RESPONSE_SCHEMA,
          },
        })
      );

      const extracted = safeJsonParse<Record<string, any>>(response.text, {});
      const combinedSecrets: string[] = [
        ...(Array.isArray(extracted.secretAttributes) ? extracted.secretAttributes : []),
        ...(privateClues ?? []),
      ].slice(0, 10);

      const embedText = `${title}. ${extracted.translatedDescriptionEN || description}. ${extracted.aiCaption || ''} ${(extracted.searchKeywords || []).join(' ')}`;
      const embedding = await generateTextEmbedding(embedText);

      // Persist secret details strictly in server-side vault (NEVER returned to clients!)
      secretVault.set(caseId, {
        caseId,
        secretAttributes: combinedSecrets,
        embedding,
        sensitiveRegions: Array.isArray(extracted.sensitiveRegions) ? extracted.sensitiveRegions : [],
        aiCaption: redactSecretsFromText(String(extracted.aiCaption || title), combinedSecrets),
        createdAt: new Date().toISOString(),
      });

      if (Boolean(extracted.hasPersonalDocs)) {
        recordServerAudit({
          actorUid: req.auth!.uid,
          actorLabel: req.auth!.email || req.auth!.uid,
          eventType: 'SENSITIVE_ITEM_MASKED',
          severity: 'medium',
          detail: `Privacy Guard automatically masked sensitive regions on case ${caseId}.`,
          caseId,
        });
      }

      const safeCaption = redactSecretsFromText(String(extracted.aiCaption || title), combinedSecrets);
      const safeTranslated = redactSecretsFromText(
        String(extracted.translatedDescriptionEN || description),
        combinedSecrets
      );

      res.json({
        modelUsed: 'gemini-4-hydrogen + gemini-embedding-2',
        publicExtraction: {
          category: extracted.category || 'Accessories',
          subcategory: extracted.subcategory || '',
          colors: Array.isArray(extracted.colors) ? extracted.colors.slice(0, 5) : [],
          brand: extracted.brand || 'Unbranded',
          material: extracted.material || 'Mixed',
          publicAttributes: {
            shape: extracted.publicAttributes?.shape || 'Standard',
            size: extracted.publicAttributes?.size || 'Medium',
            condition: extracted.publicAttributes?.condition || 'Good',
            distinctivePublicFeature: extracted.publicAttributes?.distinctivePublicFeature
              ? redactSecretsFromText(
                  String(extracted.publicAttributes.distinctivePublicFeature),
                  combinedSecrets
                )
              : undefined,
            aiCaption: safeCaption,
          },
          hasPersonalDocs: Boolean(extracted.hasPersonalDocs),
          sensitiveRegionCount: Array.isArray(extracted.sensitiveRegions)
            ? extracted.sensitiveRegions.length
            : 0,
          translatedDescriptionEN: safeTranslated,
          searchKeywords: Array.isArray(extracted.searchKeywords)
            ? extracted.searchKeywords.map((kw: unknown) =>
                redactSecretsFromText(String(kw), combinedSecrets)
              )
            : [],
          aiCaption: safeCaption,
          confidence: Number(extracted.confidence ?? 88),
          secretVaultCount: combinedSecrets.length,
          embeddingDimensions: embedding.length,
        },
      });
    } catch (err) {
      const { status, message } = getApiErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. Multi-Signal Match Engine + High-Thinking Plausibility (gemini-4-carbon ThinkingLevel.HIGH)
  app.post('/api/agent/match', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = matchRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid match request payload.' });
      return;
    }
    try {
      const { sourceCase, candidates } = parsed.data;
      const sourceText = `${sourceCase.title}. ${sourceCase.translatedDescriptionEN || sourceCase.description}. ${sourceCase.category} ${sourceCase.colors.join(' ')} ${sourceCase.brand}`;

      let sourceVec = secretVault.get(sourceCase.id)?.embedding ?? [];
      if (!sourceVec.length) {
        sourceVec = await generateTextEmbedding(sourceText);
      }

      const preScored = await Promise.all(
        candidates.map(async (cand) => {
          const isSourceLost = sourceCase.type === 'lost';
          const lost = isSourceLost ? sourceCase : cand;
          const found = isSourceLost ? cand : sourceCase;
          const distanceMeters = haversineDistanceMeters(
            lost.location.lat,
            lost.location.lng,
            found.location.lat,
            found.location.lng
          );
          const timeScore = computeTimeScore(lost.timestamp, found.timestamp);
          const locationScore = computeLocationScore(
            distanceMeters,
            lost.location.radiusMeters,
            found.location.radiusMeters
          );
          const candText = `${cand.title}. ${cand.translatedDescriptionEN || cand.description}. ${cand.category} ${cand.colors.join(' ')} ${cand.brand}`;
          let candVec = secretVault.get(cand.id)?.embedding ?? [];
          if (!candVec.length && sourceVec.length) {
            candVec = await generateTextEmbedding(candText);
          }
          const lexical = computeTokenOverlapScore(sourceText, candText);
          const semanticScore =
            sourceVec.length && candVec.length
              ? Math.max(lexical, cosineSimilarityScore(sourceVec, candVec))
              : Math.min(95, lexical + (sourceCase.category === cand.category ? 35 : 0));

          const catBonus = sourceCase.category.toLowerCase() === cand.category.toLowerCase() ? 30 : 0;
          const rankScore = semanticScore * 0.45 + timeScore * 0.2 + locationScore * 0.2 + catBonus * 0.15;
          return { cand, lost, found, distanceMeters, timeScore, locationScore, semanticScore, rankScore };
        })
      );

      const topCandidates = preScored
        .filter((item) => item.timeScore > 0)
        .sort((a, b) => b.rankScore - a.rankScore)
        .slice(0, 3);

      const results = [];
      for (const item of topCandidates) {
        const foundSecrets = secretVault.get(item.found.id)?.secretAttributes ?? [];

        const visualResp = await withTimeoutAndRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Compare these two Lost & Found items strictly on public attributes (do NOT guess or reveal secret vault items):
LOST: ${item.lost.title} | Category: ${item.lost.category} | Colors: ${item.lost.colors.join(', ')} | Brand: ${item.lost.brand} | Description: ${item.lost.translatedDescriptionEN || item.lost.description}
FOUND: ${item.found.title} | Category: ${item.found.category} | Colors: ${item.found.colors.join(', ')} | Brand: ${item.found.brand} | Description: ${item.found.translatedDescriptionEN || item.found.description}`,
            config: {
              systemInstruction: DETECTIVE_SYSTEM_PROMPT,
              responseMimeType: 'application/json',
              responseSchema: VISUAL_COMPARE_SCHEMA,
            },
          })
        );
        const visualData = safeJsonParse<Record<string, any>>(visualResp.text, {});
        const visualScore = Number(visualData.visualScore ?? 65);

        let plausibilityData: {
          plausibilityScore?: number;
          rationale?: string;
          evidenceBullets?: string[];
          explanation?: string;
        } = {};
        let thinkingModelUsed = 'gemini-4-carbon (ThinkingLevel.HIGH)';

        try {
          const plausResp = await withTimeoutAndRetry(
            () =>
              ai.models.generateContent({
                model: 'gemini-4-carbon',
                contents: `Reason deeply about physical time-and-place travel plausibility between this lost report and found report, then write a concise public-safe match explanation.
Lost item: ${item.lost.title} (${item.lost.category})
Lost at: ${item.lost.location.address} at ${item.lost.timestamp}
Found item: ${item.found.title} (${item.found.category})
Found at: ${item.found.location.address} at ${item.found.timestamp}
Straight-line distance: ${item.distanceMeters} meters.
Signals so far: visual=${visualScore}, semantic=${item.semanticScore}, time=${item.timeScore}, location=${item.locationScore}.
Visual notes: ${visualData.summary || ''}`,
                config: {
                  systemInstruction: DETECTIVE_SYSTEM_PROMPT,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
                  responseMimeType: 'application/json',
                  responseSchema: PLAUSIBILITY_SCHEMA,
                },
              }),
            { timeoutMs: 30_000, maxAttempts: 2 }
          );
          plausibilityData = safeJsonParse(plausResp.text, {});
        } catch (carbonErr) {
          console.warn('gemini-4-carbon unavailable, falling back to gemini-4-hydrogen:', carbonErr);
          thinkingModelUsed = 'gemini-4-hydrogen (ThinkingLevel.HIGH)';
          const fallbackResp = await withTimeoutAndRetry(() =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Reason about physical time-and-place travel plausibility and explain why these two items match without revealing any secret attributes.
Lost: ${item.lost.title} at ${item.lost.location.address} (${item.lost.timestamp})
Found: ${item.found.title} at ${item.found.location.address} (${item.found.timestamp})
Distance: ${item.distanceMeters}m. Visual: ${visualScore}, Semantic: ${item.semanticScore}, Time: ${item.timeScore}, Location: ${item.locationScore}.`,
              config: {
                systemInstruction: DETECTIVE_SYSTEM_PROMPT,
                thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
                responseMimeType: 'application/json',
                responseSchema: PLAUSIBILITY_SCHEMA,
              },
            })
          );
          plausibilityData = safeJsonParse(fallbackResp.text, {});
        }

        const scores = computeOverallMatchScore({
          visual: visualScore,
          semantic: item.semanticScore,
          time: item.timeScore,
          location: item.locationScore,
          plausibility: Number(plausibilityData.plausibilityScore ?? 75),
        });
        const tier = classifyMatchTier(scores.overall);

        if (tier !== 'unlikely') {
          const safePlausibility = redactSecretsFromText(
            plausibilityData.rationale || 'Timeline and proximity are physically consistent.',
            foundSecrets
          );
          const safeExplanation = redactSecretsFromText(
            plausibilityData.explanation ||
              visualData.summary ||
              'Multiple independent visual, semantic, and location signals align.',
            foundSecrets
          );
          const safeBullets = [
            ...(Array.isArray(visualData.matchingSignals) ? visualData.matchingSignals.slice(0, 2) : []),
            ...(Array.isArray(plausibilityData.evidenceBullets)
              ? plausibilityData.evidenceBullets.slice(0, 2)
              : []),
          ].map((b) => redactSecretsFromText(String(b), foundSecrets));

          results.push({
            lostCaseId: item.lost.id,
            foundCaseId: item.found.id,
            lostOwnerUid: item.lost.id === sourceCase.id ? req.auth!.uid : item.cand.ownerUid,
            foundOwnerUid: item.found.id === sourceCase.id ? req.auth!.uid : item.cand.ownerUid,
            scores,
            tier,
            distanceMeters: item.distanceMeters,
            plausibilityNote: safePlausibility,
            evidenceBullets: safeBullets,
            explanation: safeExplanation,
            modelUsed: thinkingModelUsed,
          });
        }
      }

      res.json({ matches: results.sort((a, b) => b.scores.overall - a.scores.overall) });
    } catch (err) {
      const { status, message } = getApiErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  // 4. Dynamic Interrogation Generator (gemini-4-neon using ONLY server-side Secret-Detail Vault)
  app.post('/api/agent/verify/start', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = verifyStartSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid verification start payload.' });
      return;
    }
    try {
      const claimantUid = req.auth!.uid;
      const { matchId, foundCaseId, foundTitle, foundPublicSummary, lostReportDescription } =
        parsed.data;

      // Fraud Shield lockout check bound strictly to authenticated Firebase UID
      const existingSession = Array.from(verificationStore.values()).find(
        (v) => v.matchId === matchId && v.claimantUid === claimantUid
      );
      if (existingSession?.lockedUntil && existingSession.lockedUntil > Date.now()) {
        res.status(429).json({
          error: 'Too many failed verification attempts. Locked for 24 hours by Fraud Shield.',
          lockedUntil: new Date(existingSession.lockedUntil).toISOString(),
        });
        return;
      }

      const vaultEntry = secretVault.get(foundCaseId);
      const secrets =
        vaultEntry?.secretAttributes?.length
          ? vaultEntry.secretAttributes
          : [
              'Distinctive minor wear mark or scratch not listed publicly',
              'Small personal item or accessory kept inside the compartment',
            ];

      const prompt = `Generate 4 unique ownership verification questions for a claimant claiming this found item.
Found item (public info): ${foundTitle} — ${foundPublicSummary}
SECRET VAULT DETAILS (NEVER reveal verbatim in the question text; use them to verify true ownership): ${JSON.stringify(secrets)}
Owner's original lost report: ${lostReportDescription}

Requirements:
- Q1 (type: "mcq"): Ask about a hidden mark, sticker, or interior detail with 4 options (1 true, 3 plausible decoys).
- Q2 (type: "trap_check"): Include a plausible FALSE decoy trap (with "None of these / It didn't have that" or the real detail as the correct choice) to catch dishonest guessers.
- Q3 (type: "mcq"): Ask about contents, attachment, or specific wear pattern with 4 options.
- Q4 (type: "open_detail"): Open-ended question asking the owner to describe one private mark, lock-screen clue, or interior item in their own words (options: []).`;

      let rawJson: { questions?: StoredVerification['questions'] } = {};
      let modelUsed = 'gemini-4-neon';

      try {
        const response = await withTimeoutAndRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-neon',
            contents: prompt,
            config: {
              systemInstruction: DETECTIVE_SYSTEM_PROMPT,
              responseMimeType: 'application/json',
              responseSchema: INTERROGATION_QUESTIONS_SCHEMA,
            },
          })
        );
        rawJson = safeJsonParse(response.text, {});
      } catch (neonErr) {
        console.warn('gemini-4-neon unavailable, falling back to gemini-4-hydrogen:', neonErr);
        modelUsed = 'gemini-4-hydrogen';
        const fallbackResp = await withTimeoutAndRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: prompt,
            config: {
              systemInstruction: DETECTIVE_SYSTEM_PROMPT,
              responseMimeType: 'application/json',
              responseSchema: INTERROGATION_QUESTIONS_SCHEMA,
            },
          })
        );
        rawJson = safeJsonParse(fallbackResp.text, {});
      }

      const fullQuestions = (rawJson.questions || []).slice(0, 5);
      if (fullQuestions.length === 0) {
        res.status(503).json({ error: 'Unable to generate verification questions right now. Please retry.' });
        return;
      }

      const verificationId = existingSession?.id ?? `ver_${crypto.randomBytes(6).toString('hex')}`;

      verificationStore.set(verificationId, {
        id: verificationId,
        matchId,
        foundCaseId,
        claimantUid,
        questions: fullQuestions,
        attempts: existingSession?.attempts ?? 0,
        createdAt: new Date().toISOString(),
      });

      // Return ONLY public-safe question text & options — NEVER expectedAnswer or isTrap flags!
      res.json({
        verificationId,
        modelUsed,
        attemptsUsed: existingSession?.attempts ?? 0,
        maxAttempts: 3,
        questions: fullQuestions.map((item) => ({
          id: item.id,
          q: item.q,
          type: item.type,
          options: item.options && item.options.length > 0 ? item.options : undefined,
        })),
      });
    } catch (err) {
      const { status, message } = getApiErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  // 5. Semantic Answer Grading + Fraud Shield (gemini-4-neon)
  app.post('/api/agent/verify/submit', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = verifySubmitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid verification submission.' });
      return;
    }
    try {
      const claimantUid = req.auth!.uid;
      const { verificationId, answers } = parsed.data;
      const session = verificationStore.get(verificationId);
      if (!session || session.claimantUid !== claimantUid) {
        res.status(404).json({ error: 'Verification session not found.' });
        return;
      }
      if (session.lockedUntil && session.lockedUntil > Date.now()) {
        res.status(429).json({
          error: 'Verification locked for 24 hours due to repeated failed attempts.',
          lockedUntil: new Date(session.lockedUntil).toISOString(),
        });
        return;
      }

      session.attempts += 1;

      const gradingPrompt = `Grade the claimant's answers semantically against the ground truth.
Do NOT require exact string match — accept equivalent meaning, synonyms, or partial recall.
Increase suspicionScore if the claimant picked trap decoys, gave vague guesses like "yes all of them", or contradicted the secret evidence.
NEVER include any secret attribute or expected answer in claimantMessage!
Questions and ground truth: ${JSON.stringify(
        session.questions.map((q) => ({
          id: q.id,
          q: q.q,
          expectedAnswer: q.expectedAnswer,
          isTrap: q.isTrap,
        }))
      )}
Claimant answers: ${JSON.stringify(answers)}`;

      let graded: {
        perQuestionScore?: number[];
        overallScore?: number;
        suspicionScore?: number;
        reasoning?: string;
        claimantMessage?: string;
      } = {};
      let modelUsed = 'gemini-4-neon';

      try {
        const resp = await withTimeoutAndRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-neon',
            contents: gradingPrompt,
            config: {
              systemInstruction: DETECTIVE_SYSTEM_PROMPT,
              responseMimeType: 'application/json',
              responseSchema: GRADING_SCHEMA,
            },
          })
        );
        graded = safeJsonParse(resp.text, {});
      } catch (neonErr) {
        console.warn('gemini-4-neon unavailable for grading, falling back to gemini-4-hydrogen:', neonErr);
        modelUsed = 'gemini-4-hydrogen';
        const fallbackResp = await withTimeoutAndRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: gradingPrompt,
            config: {
              systemInstruction: DETECTIVE_SYSTEM_PROMPT,
              responseMimeType: 'application/json',
              responseSchema: GRADING_SCHEMA,
            },
          })
        );
        graded = safeJsonParse(fallbackResp.text, {});
      }

      const overallScore = Math.max(0, Math.min(100, Math.round(Number(graded.overallScore ?? 0))));
      const suspicionScore = Math.max(0, Math.min(100, Math.round(Number(graded.suspicionScore ?? 25))));
      const passed = overallScore >= 75 && suspicionScore < 40;

      let result: 'passed' | 'failed' | 'locked' = passed ? 'passed' : 'failed';
      let lockedUntil: string | undefined;

      if (!passed && session.attempts >= 3) {
        result = 'locked';
        session.lockedUntil = Date.now() + 24 * 60 * 60 * 1000;
        lockedUntil = new Date(session.lockedUntil).toISOString();
      }

      // Record full internal audit reasoning STRICTLY server-side (never returned to claimant!)
      const vaultSecrets = [
        ...(secretVault.get(session.foundCaseId)?.secretAttributes ?? []),
        ...session.questions.map((q) => q.expectedAnswer),
      ];

      if (!passed) {
        recordServerAudit({
          actorUid: claimantUid,
          actorLabel: req.auth!.email || claimantUid,
          eventType: result === 'locked' ? 'FRAUD_LOCKOUT_24H' : 'VERIFICATION_FAILED',
          severity: result === 'locked' || suspicionScore >= 60 ? 'high' : 'medium',
          detail: `Match ${session.matchId}: score ${overallScore}/100, suspicion ${suspicionScore}/100, attempt ${session.attempts}/3.`,
          caseId: session.foundCaseId,
        });
      }

      const handoffCredentials = passed
        ? {
            qrToken: `FND-${crypto.randomBytes(8).toString('hex').toUpperCase()}`,
            pin: String(crypto.randomInt(100000, 999999)),
          }
        : undefined;

      const rawFeedback =
        graded.claimantMessage ||
        (passed
          ? 'Ownership verified. Detective Foundly has cleared your Safe Handoff protocol.'
          : 'Not quite enough match on the private verification checks. Please review your details carefully without guessing.');

      // Scrub any accidental secret leak from claimantMessage before sending response
      const safeFeedback = redactSecretsFromText(rawFeedback, vaultSecrets);

      res.json({
        verificationId,
        modelUsed,
        result,
        overallScore,
        suspicionScore,
        perQuestionScore: Array.isArray(graded.perQuestionScore) ? graded.perQuestionScore : [],
        attempts: session.attempts,
        maxAttempts: 3,
        lockedUntil,
        feedback: safeFeedback,
        handoffCredentials,
      });
    } catch (err) {
      const { status, message } = getApiErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  // 6. Multi-Turn Gemini Chatbot (Handoff Safe Mediator & Ask Detective Foundly)
  app.post('/api/agent/chat', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid chat payload.' });
      return;
    }
    try {
      const { mode, context, history, message } = parsed.data;
      const systemInstruction =
        mode === 'mediator'
          ? `${MEDIATOR_CHAT_SYSTEM_PROMPT}\nCase Context: ${context}`
          : `${DETECTIVE_SYSTEM_PROMPT}\nYou are chatting directly with a user in the Foundly workspace. Answer questions about case status, matching methodology, privacy guard, and safe recovery practices clearly in plain English (or the user's language).\nContext: ${context}`;

      const chat = ai.chats.create({
        model: 'gemini-4-hydrogen',
        history: history.map((h) => ({
          role: h.role,
          parts: [{ text: h.text }],
        })),
        config: {
          systemInstruction,
        },
      });

      const response = await withTimeoutAndRetry(() => chat.sendMessage({ message }));
      res.json({
        reply: response.text || 'I am reviewing the case file now.',
        modelUsed: 'gemini-4-hydrogen',
      });
    } catch (err) {
      const { status, message } = getApiErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  // 7. Google Search Grounding (gemini-4-hydrogen + googleSearch tool)
  app.post('/api/agent/search-grounding', async (req, res) => {
    const parsed = searchGroundingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid search grounding request.' });
      return;
    }
    try {
      const { query, cityOrCampus } = parsed.data;
      const response = await withTimeoutAndRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Context location: ${cityOrCampus}. Answer this Lost & Found investigative query with accurate, up-to-date real-world details (transit lost & found offices, local safety advice, or item model identification):\n${query}`,
          config: {
            tools: [{ googleSearch: {} }],
          },
        })
      );

      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources: Array<{ title: string; uri: string }> = [];
      for (const chunk of rawChunks) {
        if (chunk.web?.uri && /^https?:\/\//i.test(chunk.web.uri)) {
          sources.push({
            title: chunk.web.title || chunk.web.uri,
            uri: chunk.web.uri,
          });
        }
      }

      res.json({
        answer: response.text || 'No grounded results returned.',
        sources: sources.slice(0, 6),
        modelUsed: 'gemini-4-hydrogen + Google Search',
      });
    } catch (err) {
      const { status, message } = getApiErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  // 8. Low-Latency Translation (English / Hindi / Telugu via gemini-3.5-flash-lite)
  app.post('/api/agent/translate', async (req, res) => {
    const parsed = translateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid translation request.' });
      return;
    }
    try {
      const langNames = { en: 'English', hi: 'Hindi', te: 'Telugu' };
      const response = await withTimeoutAndRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: `Translate the following Lost & Found description naturally into ${langNames[parsed.data.targetLanguage]}. Output ONLY the translated text.\n\n${parsed.data.text}`,
        })
      );
      res.json({
        translatedText: (response.text || parsed.data.text).trim(),
        modelUsed: 'gemini-3.5-flash-lite',
      });
    } catch (err) {
      const { status, message } = getApiErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  // 9. Semantic Search over Found Items via gemini-embedding-2
  app.post('/api/agent/semantic-search', async (req, res) => {
    const parsed = semanticSearchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid semantic search request.' });
      return;
    }
    try {
      const { query, cases } = parsed.data;
      const queryVec = await generateTextEmbedding(query);

      const ranked = await Promise.all(
        cases.map(async (c) => {
          let vec = secretVault.get(c.id)?.embedding ?? [];
          if (!vec.length && queryVec.length) {
            vec = await generateTextEmbedding(c.text);
          }
          const overlap = computeTokenOverlapScore(query, c.text);
          const score =
            queryVec.length && vec.length
              ? Math.round(cosineSimilarityScore(queryVec, vec) * 0.75 + overlap * 0.25)
              : overlap;
          return { id: c.id, score };
        })
      );

      res.json({
        ranked: ranked.sort((a, b) => b.score - a.score),
        modelUsed: queryVec.length ? 'gemini-embedding-2' : 'lexical-fallback',
      });
    } catch (err) {
      const { status, message } = getApiErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  // 10. Impact Dashboard AI Prevention Tips
  app.post('/api/agent/prevention-tips', async (req, res) => {
    const parsed = preventionTipsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid prevention tips request.' });
      return;
    }
    try {
      const response = await withTimeoutAndRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Based on these aggregate Lost & Found hotspot and category statistics, produce 4 actionable, data-backed Prevention Tips for campus/city residents:\n${parsed.data.statsSummary}`,
          config: {
            systemInstruction: DETECTIVE_SYSTEM_PROMPT,
            responseMimeType: 'application/json',
            responseSchema: PREVENTION_TIPS_SCHEMA,
          },
        })
      );
      const data = safeJsonParse<{ tips?: unknown[] }>(response.text, { tips: [] });
      res.json({
        tips: Array.isArray(data.tips) ? data.tips : [],
        modelUsed: 'gemini-4-hydrogen',
      });
    } catch (err) {
      const { status, message } = getApiErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);

  // Mount Vite middleware in dev, or serve static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Foundly Detective Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Foundly server:', err);
  process.exit(1);
});
