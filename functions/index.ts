/**
 * Foundly Firebase Cloud Functions (2nd Gen, Node 20, TypeScript)
 * Self-contained deployable pipeline for autonomous Detective Foundly operations:
 *   runCloudIntakePipeline -> runCloudMatchPipeline -> runCloudVerificationGenerator
 *   -> runCloudAnswerGrader -> runCloudPreventionTips
 */
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  DETECTIVE_SYSTEM_PROMPT,
  GRADING_SCHEMA,
  INTAKE_RESPONSE_SCHEMA,
  INTERROGATION_QUESTIONS_SCHEMA,
  PLAUSIBILITY_SCHEMA,
  PREVENTION_TIPS_SCHEMA,
} from './prompts.js';
import {
  computeLocationScore,
  computeOverallMatchScore,
  computeTimeScore,
  cosineSimilarityScore,
  haversineDistanceMeters,
} from './scoring.js';

function getGeminiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    try {
      return JSON.parse(cleaned) as T;
    } catch {
      return fallback;
    }
  }
}

async function withTimeoutAndRetry<T>(
  fn: () => Promise<T>,
  timeoutMs = 25_000,
  maxAttempts = 2
): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < maxAttempts; i++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        fn(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Gemini Cloud Function call timed out')), timeoutMs);
        }),
      ]);
    } catch (err) {
      lastErr = err;
      if (i < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, 500 * Math.pow(2, i)));
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw lastErr;
}

export async function runCloudIntakePipeline(input: {
  title: string;
  description: string;
  language: string;
  imageBase64?: string;
  imageMimeType?: string;
}) {
  const ai = getGeminiClient();
  const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
  if (input.imageBase64 && input.imageMimeType) {
    parts.push({ inlineData: { data: input.imageBase64, mimeType: input.imageMimeType } });
  }
  parts.push({
    text: `Analyze this Lost & Found report and separate PUBLIC attributes from SECRET vault attributes (scratches, stickers, contents, serial fragments, lockscreen clues). Flag faces/IDs/bank cards under sensitiveRegions and hasPersonalDocs.
Title: ${input.title}
Description (${input.language}): ${input.description}`,
  });

  const intakeResp = await withTimeoutAndRetry(() =>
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

  const parsed = safeJsonParse<Record<string, any>>(intakeResp.text, {});

  let embedding: number[] = [];
  try {
    const embedResp = await withTimeoutAndRetry(
      () =>
        ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: `${input.title}. ${parsed.translatedDescriptionEN || input.description}. ${parsed.aiCaption || ''}`,
        }),
      12_000,
      2
    );
    embedding = embedResp.embeddings?.[0]?.values ?? [];
  } catch {
    embedding = [];
  }

  return {
    intake: parsed,
    embedding,
  };
}

export async function runCloudMatchPipeline(input: {
  lostCase: {
    title: string;
    description: string;
    category: string;
    timestamp: string;
    location: { lat: number; lng: number; address: string; radiusMeters: number };
    embedding?: number[];
  };
  foundCase: {
    title: string;
    description: string;
    category: string;
    timestamp: string;
    location: { lat: number; lng: number; address: string; radiusMeters: number };
    embedding?: number[];
  };
  visualScore: number;
}) {
  const ai = getGeminiClient();
  const distanceMeters = haversineDistanceMeters(
    input.lostCase.location.lat,
    input.lostCase.location.lng,
    input.foundCase.location.lat,
    input.foundCase.location.lng
  );
  const timeScore = computeTimeScore(input.lostCase.timestamp, input.foundCase.timestamp);
  const locationScore = computeLocationScore(
    distanceMeters,
    input.lostCase.location.radiusMeters,
    input.foundCase.location.radiusMeters
  );
  const semanticScore =
    input.lostCase.embedding?.length && input.foundCase.embedding?.length
      ? cosineSimilarityScore(input.lostCase.embedding, input.foundCase.embedding)
      : 78;

  const prompt = `Evaluate physical travel plausibility and produce a public-safe match explanation.
Lost item: ${input.lostCase.title} — ${input.lostCase.description}
Lost at: ${input.lostCase.location.address} on ${input.lostCase.timestamp}
Found item: ${input.foundCase.title} — ${input.foundCase.description}
Found at: ${input.foundCase.location.address} on ${input.foundCase.timestamp}
Distance between pins: ${distanceMeters} meters.
Visual score: ${input.visualScore}/100, Semantic score: ${semanticScore}/100, Time score: ${timeScore}/100, Location score: ${locationScore}/100.`;

  let plausibility: Record<string, any> = {};
  try {
    const resp = await withTimeoutAndRetry(
      () =>
        ai.models.generateContent({
          model: 'gemini-4-carbon',
          contents: prompt,
          config: {
            systemInstruction: DETECTIVE_SYSTEM_PROMPT,
            thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
            responseMimeType: 'application/json',
            responseSchema: PLAUSIBILITY_SCHEMA,
          },
        }),
      30_000,
      2
    );
    plausibility = safeJsonParse(resp.text, {});
  } catch {
    const fallbackResp = await withTimeoutAndRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction: DETECTIVE_SYSTEM_PROMPT,
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
          responseMimeType: 'application/json',
          responseSchema: PLAUSIBILITY_SCHEMA,
        },
      })
    );
    plausibility = safeJsonParse(fallbackResp.text, {});
  }

  const scores = computeOverallMatchScore({
    visual: input.visualScore,
    semantic: semanticScore,
    time: timeScore,
    location: locationScore,
    plausibility: Number(plausibility.plausibilityScore ?? 75),
  });

  return {
    scores,
    distanceMeters,
    plausibilityNote: String(plausibility.rationale || ''),
    evidenceBullets: Array.isArray(plausibility.evidenceBullets) ? plausibility.evidenceBullets : [],
    explanation: String(plausibility.explanation || ''),
  };
}

export async function runCloudVerificationGenerator(input: {
  foundTitle: string;
  foundPublicSummary: string;
  secretAttributes: string[];
  lostReportDescription: string;
}) {
  const ai = getGeminiClient();
  const prompt = `Generate 4 fair ownership verification questions for a claimant trying to prove they own this found item.
Found item (public): ${input.foundTitle} — ${input.foundPublicSummary}
SECRET VAULT ATTRIBUTES (ground truth, NEVER disclose directly in questions): ${JSON.stringify(input.secretAttributes)}
Claimant's original lost report: ${input.lostReportDescription}
Mix: 1 multiple-choice with plausible decoys (mcq), 1 subtle trap question with a plausible false option (trap_check), 1 specific visual/feature check (mcq), and 1 open-ended "describe hidden contents or wear marks" question (open_detail).`;

  try {
    const resp = await withTimeoutAndRetry(() =>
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
    return safeJsonParse(resp.text, { questions: [] });
  } catch {
    const fallback = await withTimeoutAndRetry(() =>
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
    return safeJsonParse(fallback.text, { questions: [] });
  }
}

export async function runCloudAnswerGrader(input: {
  questionsAndExpected: Array<{ id: string; q: string; expectedAnswer: string; isTrap: boolean }>;
  claimantAnswers: string[];
}) {
  const ai = getGeminiClient();
  const prompt = `Semantically grade the claimant's answers against the secret ground truth. Accept synonyms and natural phrasing; penalize contradictions or falling for trap decoys. NEVER include secret details in claimantMessage.
Questions & ground truth: ${JSON.stringify(input.questionsAndExpected)}
Claimant answers (same order): ${JSON.stringify(input.claimantAnswers)}`;

  try {
    const resp = await withTimeoutAndRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-neon',
        contents: prompt,
        config: {
          systemInstruction: DETECTIVE_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseSchema: GRADING_SCHEMA,
        },
      })
    );
    return safeJsonParse(resp.text, {});
  } catch {
    const fallback = await withTimeoutAndRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction: DETECTIVE_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseSchema: GRADING_SCHEMA,
        },
      })
    );
    return safeJsonParse(fallback.text, {});
  }
}

export async function runCloudPreventionTips(statsSummary: string) {
  const ai = getGeminiClient();
  const resp = await withTimeoutAndRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Generate 4 concrete, data-driven Lost & Found prevention tips based on these hotspot and category analytics:\n${statsSummary}`,
      config: {
        systemInstruction: DETECTIVE_SYSTEM_PROMPT,
        responseMimeType: 'application/json',
        responseSchema: PREVENTION_TIPS_SCHEMA,
      },
    })
  );
  return safeJsonParse(resp.text, { tips: [] });
}
