import assert from 'node:assert/strict';
import { getActiveVerificationLock, recordVerificationAttempt } from './verificationAttempts.ts';

const now = Date.UTC(2026, 11, 9);
const lockExpiresAt = now + 24 * 60 * 60 * 1000;
const state = { attempts: 0 };

assert.equal(getActiveVerificationLock(state, now), undefined);
assert.equal(recordVerificationAttempt(state, false, now), undefined);
assert.equal(recordVerificationAttempt(state, false, now), undefined);
assert.equal(recordVerificationAttempt(state, false, now), new Date(lockExpiresAt).toISOString());
assert.equal(getActiveVerificationLock(state, lockExpiresAt - 1), new Date(lockExpiresAt).toISOString());
assert.equal(getActiveVerificationLock(state, lockExpiresAt), undefined);
assert.equal(state.attempts, 0);
assert.equal(recordVerificationAttempt(state, false, lockExpiresAt), undefined);
assert.equal(state.attempts, 1);

const passingState = { attempts: 2 };
assert.equal(recordVerificationAttempt(passingState, true, now), undefined);
assert.equal(passingState.attempts, 3);

console.log('Verification attempt and lock expiry tests passed.');
