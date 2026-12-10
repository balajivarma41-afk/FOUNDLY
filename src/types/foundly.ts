export type LanguageCode = 'en' | 'hi' | 'te';

export type CaseType = 'lost' | 'found';

export type CaseStatus = 'open' | 'matched' | 'verifying' | 'handoff' | 'closed' | 'expired';

export type MatchStatus = 'suggested' | 'verifying' | 'verified' | 'rejected' | 'completed';

export type AgentStepType =
  | 'intake'
  | 'investigate'
  | 'match'
  | 'interrogate'
  | 'notify'
  | 'handoff'
  | 'close'
  | 'stakeout'
  | 'privacy';

export interface CaseLocation {
  lat: number;
  lng: number;
  address: string;
  radiusMeters: number;
}

export interface PublicAttributes {
  shape?: string;
  size?: string;
  condition?: string;
  distinctivePublicFeature?: string;
  aiCaption?: string;
}

export interface CaseFile {
  id: string;
  publicationVersion?: number;
  caseNumber: string;
  type: CaseType;
  ownerUid: string;
  ownerName?: string;
  visibility: 'public' | 'private';
  status: CaseStatus;
  title: string;
  description: string;
  translatedDescriptionEN?: string;
  category: string;
  subcategory?: string;
  colors: string[];
  brand: string;
  material: string;
  imageUrls: string[];
  blurredImageUrls?: string[];
  sensitiveFlag: boolean;
  sensitiveReason?: string;
  publicAttributes: PublicAttributes;
  location: CaseLocation;
  holdingLocation?: string;
  language: LanguageCode;
  timestamp: string;
  createdAt: string;
  updatedAt?: string;
  searchKeywords?: string[];
}

export interface MatchScores {
  visual: number;
  semantic: number;
  time: number;
  location: number;
  plausibility: number;
  overall: number;
}

export interface CaseMatch {
  id: string;
  lostCaseId: string;
  foundCaseId: string;
  lostOwnerUid: string;
  foundOwnerUid: string;
  scores: MatchScores;
  explanation: string;
  plausibilityNote: string;
  tier: 'match' | 'possible';
  status: MatchStatus;
  handoffId?: string;
  createdAt: string;
}

export interface AgentLogStep {
  id: string;
  caseId: string;
  caseOwnerUid: string;
  stepType: AgentStepType;
  title: string;
  detail: string;
  confidence: number;
  evidence: string[];
  modelUsed?: string;
  createdAt: string;
}

export interface VerificationQuestion {
  id: string;
  q: string;
  type: 'mcq' | 'text' | 'trap_check' | 'open_detail';
  options?: string[];
}

export interface VerificationSession {
  id: string;
  matchId: string;
  claimantUid: string;
  questions: VerificationQuestion[];
  answers: string[];
  score: number;
  suspicion: number;
  attempts: number;
  maxAttempts: number;
  lockedUntil?: string;
  result: 'pending' | 'passed' | 'failed' | 'locked';
  feedback?: string;
  perQuestionScores?: number[];
  createdAt: string;
}

export type HandoffDisposition = 'return-to-matching' | 'mark-completed';

export interface HandoffRecord {
  id: string;
  matchId: string;
  lostCaseId: string;
  foundCaseId: string;
  ownerUid: string;
  finderUid: string;
  meetupSuggestion: string;
  collectionPointId?: string;
  qrToken: string;
  pin: string;
  confirmedByOwner: boolean;
  confirmedByFinder: boolean;
  status: 'active' | 'completed' | 'cancelled';
  credentialExpiresAt?: string;
  reservationExpiresAt?: string;
  reviewRequested?: boolean;
  createdAt: string;
  completedAt?: string;
}

export interface CollectionPoint {
  id: string;
  name: string;
  type: 'security_desk' | 'police_station' | 'campus_hub' | 'partner_shop';
  lat: number;
  lng: number;
  address: string;
  hours: string;
  contact: string;
}

export interface AppNotification {
  id: string;
  uid: string;
  title: string;
  body: string;
  caseId?: string;
  matchId?: string;
  handoffId?: string;
  read: boolean;
  createdAt: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email?: string;
  photoURL?: string;
  language: LanguageCode;
  karma: number;
  badges: string[];
  itemsReturned: number;
  trustScore: number;
  isAdmin?: boolean;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorLabel?: string;
  eventType: string;
  severity: 'low' | 'medium' | 'high';
  detail: string;
  caseId?: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model' | 'system';
  text: string;
  sources?: { title: string; uri: string }[];
  timestamp: string;
}

export interface PreventionTip {
  title: string;
  insight: string;
  action: string;
  category: string;
}

export interface GroundedSource {
  title: string;
  uri: string;
}
