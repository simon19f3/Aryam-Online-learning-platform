import assert from 'node:assert/strict';
import { nextDecision, occurrences, expired, windowState } from '../src/meetings/rules.ts';
assert.equal(windowState(900000, 0), 'OPEN');
assert.equal(windowState(900001, 0), 'UPCOMING');
assert.equal(expired(1000, 901000), true);
assert.equal(expired(1000, 900999), false);
assert.equal(nextDecision('REJECTED', 'approve'), null);
assert.equal(nextDecision('REVOKED', 'reopen'), 'PENDING');
assert.equal(nextDecision('APPROVED', 'revoke'), 'REVOKED');
assert.equal(nextDecision('PENDING', 'cancel'), 'CANCELLED');
assert.equal(nextDecision('PENDING', 'approve'), 'APPROVED');
assert.equal(nextDecision('EXPIRED', 'approve'), null);
assert.deepEqual(
  occurrences(1, 2, 2).map((s) => +s.endTime),
  [2, 604800002],
);
assert.throws(() => occurrences(3, 1, 12));
console.log('12 scheduling and request checks passed');
