export const MAX_VERIFICATION_ATTEMPTS = 3;
const LOCKOUT_MS = 24 * 60 * 60 * 1000;

interface VerificationAttemptState {
  attempts: number;
  lockedUntil?: number;
}

export function getActiveVerificationLock(
  state: VerificationAttemptState,
  now = Date.now()
): string | undefined {
  if (state.lockedUntil === undefined) return;
  if (state.lockedUntil > now) {
    return new Date(state.lockedUntil).toISOString();
  }
  state.attempts = 0;
  delete state.lockedUntil;
}

export function recordVerificationAttempt(
  state: VerificationAttemptState,
  passed: boolean,
  now = Date.now()
): string | undefined {
  state.attempts += 1;
  if (passed || state.attempts < MAX_VERIFICATION_ATTEMPTS) return;
  state.lockedUntil = now + LOCKOUT_MS;
  return new Date(state.lockedUntil).toISOString();
}
