import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eligibleUnderPolicy } from '../src/common/eligibility.ts';

const account = {
  id: 'student',
  accountStatus: 'ACTIVE',
  ageCategory: 'MINOR',
  emailVerifiedAt: new Date(),
};
const consent = {
  status: 'VERIFIED',
  policyVersion: 'test-v1',
  verifiedAt: new Date(),
  revokedAt: null,
};

for (const [name, user, record, policy, expected] of [
  ['verified adult', { ageCategory: 'ADULT' }, null, undefined, true],
  ['suspended student', { accountStatus: 'SUSPENDED' }, consent, 'test-v1', false],
  ['unverified email', { emailVerifiedAt: null }, consent, 'test-v1', false],
  ['unknown age', { ageCategory: 'UNKNOWN' }, consent, 'test-v1', false],
  ['policy disabled', {}, consent, undefined, false],
  ['blank policy', {}, { ...consent, policyVersion: ' ' }, ' ', false],
  ['no guardian authorization', {}, null, 'test-v1', false],
  ['old policy', {}, consent, 'test-v2', false],
  ['revocation', {}, { ...consent, status: 'REVOKED' }, 'test-v1', false],
  ['inconsistent revoked record', {}, { ...consent, revokedAt: new Date() }, 'test-v1', false],
  ['missing verification date', {}, { ...consent, verifiedAt: null }, 'test-v1', false],
  ['documented current authorization', {}, consent, 'test-v1', true],
]) {
  test(name, async () => {
    const actual = await eligibleUnderPolicy({ ...account, ...user }, policy, async (id) => {
      assert.equal(id, account.id);
      return record;
    });
    assert.equal(actual, expected);
  });
}
