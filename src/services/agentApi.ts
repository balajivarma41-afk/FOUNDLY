import type {
  AuditLogEntry,
  CaseFile,
  CaseLocation,
  CaseMatch,
  CaseType,
  GroundedSource,
  HandoffDisposition,
  HandoffRecord,
  LanguageCode,
  PreventionTip,
  VerificationQuestion,
} from '../types/foundly.ts';
import { readAgentResponse } from './agentApiResponse.ts';

async function requestJson<T>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const { getAuthHeaders } = await import('../lib/firebase.ts');
  const headers = await getAuthHeaders();
  const response = await fetch(url, body === undefined
    ? { headers, signal }
    : {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
  return readAgentResponse<T>(response);
}

export interface ReportPayload {
  caseId: string;
  type: CaseType;
  title: string;
  description: string;
  language: LanguageCode;
  category: string;
  brand: string;
  material: string;
  colors: string[];
  location: CaseLocation;
  holdingLocation?: string;
  timestamp: string;
  images?: string[];
  privateClues?: string[];
  sensitiveFlag?: boolean;
}

export interface PrivateReportDetails {
  title: string;
  description: string;
  brand: string;
  material: string;
  colors: string[];
  location: CaseLocation;
  holdingLocation?: string;
  timestamp: string;
  photoCount: number;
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
  handoff?: HandoffRecord;
}

export const agentApi = {
  submitCase(payload: ReportPayload) {
    return requestJson<{ case: CaseFile; matches: CaseMatch[] }>('/api/agent/intake', payload);
  },

  readPrivateReport(caseId: string) {
    return requestJson<{ details: PrivateReportDetails }>('/api/agent/case/private', { caseId });
  },

  readPrivatePhoto(caseId: string, index: number, signal?: AbortSignal) {
    return requestJson<{ imageDataUrl: string }>('/api/agent/case/photo', { caseId, index }, signal);
  },

  findMatches(caseId: string) {
    return requestJson<{ matches: CaseMatch[] }>('/api/agent/match', { caseId });
  },

  dismissMatch(matchId: string) {
    return requestJson<{ match: CaseMatch }>('/api/agent/match/dismiss', { matchId });
  },

  startVerification(matchId: string, signal?: AbortSignal) {
    return requestJson<VerifyStartResponse>('/api/agent/verify/start', { matchId }, signal);
  },

  submitVerification(verificationId: string, answers: string[], requestId: string) {
    return requestJson<VerifySubmitResponse>('/api/agent/verify/submit', { verificationId, answers, requestId });
  },

  readHandoff(handoffId: string, signal?: AbortSignal) {
    return requestJson<{ handoff: HandoffRecord }>('/api/agent/handoff/read', { handoffId }, signal);
  },

  confirmHandoff(handoffId: string, credential?: string) {
    return requestJson<{ handoff: HandoffRecord }>('/api/agent/handoff/confirm', { handoffId, credential });
  },

  cancelHandoff(handoffId: string) {
    return requestJson<{ handoff: HandoffRecord }>('/api/agent/handoff/cancel', { handoffId });
  },

  getHandoffsForReview() {
    return requestJson<{ handoffs: HandoffRecord[] }>('/api/admin/handoffs/review');
  },

  resolveHandoff(handoffId: string, disposition: HandoffDisposition) {
    return requestJson<{ handoff: HandoffRecord }>('/api/admin/handoffs/resolve', { handoffId, disposition });
  },

  archiveCase(caseId: string) {
    return requestJson<{ case: CaseFile }>('/api/admin/cases/archive', { caseId });
  },

  getAdminAuditLogs() {
    return requestJson<{ auditLogs: AuditLogEntry[] }>('/api/admin/audit-logs');
  },

  chat(payload: {
    mode: 'mediator' | 'detective';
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

  generatePreventionTips(statsSummary: string) {
    return requestJson<{ tips: PreventionTip[]; modelUsed: string }>('/api/agent/prevention-tips', {
      statsSummary,
    });
  },
};
