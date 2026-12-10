import type {
  AuditLogEntry,
  CaseFile,
  GroundedSource,
  LanguageCode,
  MatchScores,
  PreventionTip,
  VerificationQuestion,
} from '../types/foundly.ts';
import { getAuthHeaders } from '../lib/firebase.ts';

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const authHeaders = await getAuthHeaders();
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data as T;
}

async function getJson<T>(url: string): Promise<T> {
  const authHeaders = await getAuthHeaders();
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      ...authHeaders,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data as T;
}

export interface IntakePreviewResponse {
  modelUsed: string;
  preview: {
    category?: string;
    subcategory?: string;
    colors?: string[];
    brand?: string;
    material?: string;
    hasPersonalDocs?: boolean;
    aiCaption?: string;
    translatedDescriptionEN?: string;
  };
}

export interface IntakeResponse {
  modelUsed: string;
  publicExtraction: {
    category: string;
    subcategory: string;
    colors: string[];
    brand: string;
    material: string;
    publicAttributes: {
      shape?: string;
      size?: string;
      condition?: string;
      distinctivePublicFeature?: string;
      aiCaption?: string;
    };
    hasPersonalDocs: boolean;
    sensitiveRegionCount: number;
    translatedDescriptionEN: string;
    searchKeywords: string[];
    aiCaption: string;
    confidence: number;
    secretVaultCount: number;
    embeddingDimensions: number;
  };
}

export interface MatchEngineResult {
  matches: Array<{
    lostCaseId: string;
    foundCaseId: string;
    lostOwnerUid: string;
    foundOwnerUid: string;
    scores: MatchScores;
    tier: 'match' | 'possible';
    distanceMeters: number;
    plausibilityNote: string;
    evidenceBullets: string[];
    explanation: string;
    modelUsed: string;
  }>;
}

export interface VerifyStartResponse {
  verificationId: string;
  modelUsed: string;
  attemptsUsed: number;
  maxAttempts: number;
  questions: VerificationQuestion[];
}

export interface VerifySubmitResponse {
  verificationId: string;
  modelUsed: string;
  result: 'passed' | 'failed' | 'locked';
  overallScore: number;
  suspicionScore: number;
  perQuestionScore: number[];
  attempts: number;
  maxAttempts: number;
  lockedUntil?: string;
  feedback: string;
  handoffCredentials?: {
    qrToken: string;
    pin: string;
  };
}

export const agentApi = {
  previewIntake(payload: {
    title: string;
    description: string;
    language: LanguageCode;
    imageDataUrl?: string;
  }) {
    return postJson<IntakePreviewResponse>('/api/agent/preview', payload);
  },

  runIntake(payload: {
    caseId: string;
    type: 'lost' | 'found';
    title: string;
    description: string;
    language: LanguageCode;
    imageDataUrl?: string;
    privateClues?: string[];
  }) {
    return postJson<IntakeResponse>('/api/agent/intake', payload);
  },

  findMatches(sourceCase: CaseFile, candidates: CaseFile[]) {
    return postJson<MatchEngineResult>('/api/agent/match', {
      sourceCase: {
        id: sourceCase.id,
        type: sourceCase.type,
        title: sourceCase.title,
        description: sourceCase.description,
        translatedDescriptionEN: sourceCase.translatedDescriptionEN,
        category: sourceCase.category,
        colors: sourceCase.colors,
        brand: sourceCase.brand,
        timestamp: sourceCase.timestamp,
        location: sourceCase.location,
      },
      candidates: candidates.map((c) => ({
        id: c.id,
        type: c.type,
        ownerUid: c.ownerUid,
        title: c.title,
        description: c.description,
        translatedDescriptionEN: c.translatedDescriptionEN,
        category: c.category,
        colors: c.colors,
        brand: c.brand,
        timestamp: c.timestamp,
        location: c.location,
      })),
    });
  },

  startVerification(payload: {
    matchId: string;
    foundCaseId: string;
    foundTitle: string;
    foundPublicSummary: string;
    lostReportDescription: string;
  }) {
    return postJson<VerifyStartResponse>('/api/agent/verify/start', payload);
  },

  submitVerification(payload: { verificationId: string; answers: string[] }) {
    return postJson<VerifySubmitResponse>('/api/agent/verify/submit', payload);
  },

  getAdminAuditLogs() {
    return getJson<{ auditLogs: AuditLogEntry[] }>('/api/admin/audit-logs');
  },

  chat(payload: {
    mode: 'mediator' | 'detective';
    context?: string;
    history: Array<{ role: 'user' | 'model'; text: string }>;
    message: string;
  }) {
    return postJson<{ reply: string; modelUsed: string }>('/api/agent/chat', payload);
  },

  searchGrounding(payload: { query: string; cityOrCampus?: string }) {
    return postJson<{ answer: string; sources: GroundedSource[]; modelUsed: string }>(
      '/api/agent/search-grounding',
      payload
    );
  },

  translate(payload: { text: string; targetLanguage: LanguageCode }) {
    return postJson<{ translatedText: string; modelUsed: string }>('/api/agent/translate', payload);
  },

  semanticSearch(payload: { query: string; cases: Array<{ id: string; text: string }> }) {
    return postJson<{ ranked: Array<{ id: string; score: number }>; modelUsed: string }>(
      '/api/agent/semantic-search',
      payload
    );
  },

  generatePreventionTips(statsSummary: string) {
    return postJson<{ tips: PreventionTip[]; modelUsed: string }>('/api/agent/prevention-tips', {
      statsSummary,
    });
  },
};
