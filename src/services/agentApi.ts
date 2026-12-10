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
import { readAgentResponse } from './agentApiResponse.ts';

async function requestJson<T>(url: string, body?: unknown): Promise<T> {
  const authHeaders = await getAuthHeaders();
  const response = await fetch(
    url,
    body === undefined
      ? { headers: authHeaders }
      : {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
  );
  return readAgentResponse<T>(response);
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
    return requestJson<IntakePreviewResponse>('/api/agent/preview', payload);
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
    return requestJson<IntakeResponse>('/api/agent/intake', payload);
  },

  findMatches(sourceCase: CaseFile, candidates: CaseFile[]) {
    return requestJson<MatchEngineResult>('/api/agent/match', {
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
    return requestJson<VerifyStartResponse>('/api/agent/verify/start', payload);
  },

  submitVerification(payload: { verificationId: string; answers: string[] }) {
    return requestJson<VerifySubmitResponse>('/api/agent/verify/submit', payload);
  },

  getAdminAuditLogs() {
    return requestJson<{ auditLogs: AuditLogEntry[] }>('/api/admin/audit-logs');
  },

  chat(payload: {
    mode: 'mediator' | 'detective';
    context?: string;
    history: Array<{ role: 'user' | 'model'; text: string }>;
    message: string;
  }) {
    return requestJson<{ reply: string; modelUsed: string }>('/api/agent/chat', payload);
  },

  searchGrounding(payload: { query: string; cityOrCampus?: string }) {
    return requestJson<{ answer: string; sources: GroundedSource[]; modelUsed: string }>(
      '/api/agent/search-grounding',
      payload
    );
  },

  translate(payload: { text: string; targetLanguage: LanguageCode }) {
    return requestJson<{ translatedText: string; modelUsed: string }>('/api/agent/translate', payload);
  },

  semanticSearch(payload: { query: string; cases: Array<{ id: string; text: string }> }) {
    return requestJson<{ ranked: Array<{ id: string; score: number }>; modelUsed: string }>(
      '/api/agent/semantic-search',
      payload
    );
  },

  generatePreventionTips(statsSummary: string) {
    return requestJson<{ tips: PreventionTip[]; modelUsed: string }>('/api/agent/prevention-tips', {
      statsSummary,
    });
  },
};
