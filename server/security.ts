import { createHash } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import firebaseConfig from '../firebase-applet-config.json';

const production = process.env.NODE_ENV === 'production';
if (production && [
  'FIREBASE_AUTH_EMULATOR_HOST', 'FIRESTORE_EMULATOR_HOST',
  'STORAGE_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST',
].some((key) => process.env[key])) {
  throw new Error('Firebase emulators cannot be used in production.');
}

const projectId = (process.env.FIREBASE_PROJECT_ID ?? firebaseConfig.projectId).trim();
const databaseId = (process.env.FIREBASE_DATABASE_ID ?? firebaseConfig.firestoreDatabaseId).trim();
const storageBucket = (process.env.FIREBASE_STORAGE_BUCKET ?? firebaseConfig.storageBucket).trim();

if (!projectId || !databaseId || !storageBucket) {
  throw new Error('Firebase project ID, Firestore database ID and Cloud Storage bucket are required.');
}

const firebase = initializeApp({ projectId, storageBucket, credential: applicationDefault() });
const auth = getAuth(firebase);
export const db = getFirestore(firebase, databaseId);
export const storage = getStorage(firebase).bucket();

export const PUBLICATION_VERSION = 2;

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export interface AuthenticatedRequest extends Request {
  account: { uid: string; admin: boolean };
}

export function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const header = req.get('authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token || token.length > 8192) throw new Error();
    const verified = await auth.verifyIdToken(token);
    if (verified.email_verified !== true || !/^[a-zA-Z0-9_-]{1,128}$/.test(verified.uid)) {
      res.status(403).json({ error: 'A verified email is required.' });
      return;
    }
    (req as AuthenticatedRequest).account = { uid: verified.uid, admin: verified.admin === true };
    next();
  } catch {
    res.status(401).json({ error: 'Sign in with a verified account to continue.' });
  }
}

export async function isAdmin(account: AuthenticatedRequest['account']) {
  return account.admin || (await db.collection('admins').doc(account.uid).get()).exists;
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
function dailyLimit(value: string | undefined, fallback: number) {
  const number = Number(value ?? fallback);
  return Number.isInteger(number) && number >= 0 ? number : fallback;
}
const aiDailyLimit = dailyLimit(process.env.AI_DAILY_REQUEST_LIMIT, 300);
const intakeDailyLimit = dailyLimit(process.env.INTAKE_DAILY_REQUEST_LIMIT, 1_000);

export async function chargeQuota(uid: string, kind: 'workflow' | 'intake' | 'ai') {
  const now = Date.now();
  const limits = [{ key: uid, scope: 'account', window: MINUTE_MS, max: kind === 'ai' ? 12 : 90 }];
  if (kind === 'intake') {
    limits.push(
      { key: uid, scope: 'account', window: DAY_MS, max: 20 },
      { key: '', scope: 'service', window: DAY_MS, max: intakeDailyLimit },
    );
  }
  if (kind === 'ai') limits.push({ key: '', scope: 'service', window: DAY_MS, max: aiDailyLimit });
  const entries = limits.map(({ key, scope, window, max }) => {
    const period = Math.floor(now / window);
    return {
      ref: db.collection('quotaBuckets').doc(digest(JSON.stringify([kind, scope, key, window, period]))),
      max,
      expiresAt: Timestamp.fromMillis((period + 1) * window),
    };
  });

  await db.runTransaction(async (tx) => {
    const docs = await tx.getAll(...entries.map((entry) => entry.ref));
    const counts = docs.map((doc) => Number(doc.data()?.count ?? 0));
    if (entries.some((entry, index) => counts[index] >= entry.max)) {
      throw new ApiError(429, 'Request limit reached. Please try again later.');
    }
    entries.forEach(({ ref, expiresAt }, index) => tx.set(ref, {
      count: counts[index] + 1,
      expiresAt,
    }));
  });
}
