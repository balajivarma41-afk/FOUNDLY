import assert from 'node:assert/strict';
import { planHandoffConfirmation } from './handoffConfirmation.ts';

const pending = { status: 'active', confirmedByOwner: false, confirmedByFinder: false } as const;
const ownerConfirmed = { ...pending, confirmedByOwner: true };
const finderConfirmed = { ...pending, confirmedByFinder: true };
assert.deepEqual(planHandoffConfirmation(pending, 'owner'), { flag: 'confirmedByOwner', status: 'active' });
assert.deepEqual(planHandoffConfirmation(pending, 'finder'), { flag: 'confirmedByFinder', status: 'active' });
assert.deepEqual(planHandoffConfirmation(ownerConfirmed, 'finder'), { flag: 'confirmedByFinder', status: 'completed' });
assert.deepEqual(planHandoffConfirmation(finderConfirmed, 'owner'), { flag: 'confirmedByOwner', status: 'completed' });
assert.equal(planHandoffConfirmation(ownerConfirmed, 'owner'), null);
assert.equal(planHandoffConfirmation({ ...pending, status: 'cancelled' }, 'owner'), null);
assert.equal(planHandoffConfirmation({ ...pending, status: 'completed' }, 'finder'), null);

console.log('Handoff confirmation checks passed.');
