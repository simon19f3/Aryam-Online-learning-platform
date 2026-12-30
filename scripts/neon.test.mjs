import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readNeonEnv, validateTarget } from './neon-env.mjs';

const direct = 'postgresql://role:example@ep-unit.us-east-2.aws.neon.tech/aryam?sslmode=require&channel_binding=require';
const pooled = direct.replace('ep-unit.', 'ep-unit-pooler.');
const env = { DATABASE_URL: pooled, DIRECT_URL: direct };
const file = 'DATABASE_URL="' + pooled + '"\nDATABASE_URL_UNPOOLED="' + direct + '"\n';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'aryam-neon-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('maps only the two Neon variables to Prisma, ignoring stale DIRECT_URL', t => {
  const root = fixture(t);
  writeFileSync(join(root, '.env.local'), file + 'DIRECT_URL=other\nJWT_SECRET=ignored');
  assert.deepEqual(readNeonEnv(root), env);
  validateTarget(env, direct);
});

test('uses the CLI file preference without mixing credentials across files', t => {
  const root = fixture(t);
  assert.throws(() => readNeonEnv(root), /Missing root/);
  writeFileSync(join(root, '.env.local'), file);
  writeFileSync(join(root, '.env'), 'DATABASE_URL=' + pooled);
  assert.throws(() => readNeonEnv(root), /env pull/);
  writeFileSync(join(root, '.env'), file.replaceAll('ep-unit', 'ep-second'));
  assert.match(readNeonEnv(root).DIRECT_URL, /ep-second\./);
});

test('rejects other branches, databases, schemas, and reversed URLs', () => {
  assert.throws(() => validateTarget(env, direct.replace('ep-unit', 'ep-other')), /target/);
  assert.throws(() => validateTarget(env, direct.replace('/aryam', '/other')), /target/);
  for (const url of [direct, pooled.replace('ep-unit', 'ep-other'), pooled + '&schema=other']) {
    assert.throws(() => validateTarget({ ...env, DATABASE_URL: url }, direct), /target/);
  }
  assert.throws(() => validateTarget({ ...env, DIRECT_URL: pooled }, pooled), /target/);
});

test('rejects insecure and invalid URLs without leaking their contents', () => {
  for (const url of ['example', direct.replace('require', 'disable'), direct.replace('.tech', '.tech.invalid')]) {
    assert.throws(() => validateTarget({ ...env, DIRECT_URL: url }, direct),
      error => /TLS/.test(error.message) && !error.message.includes('example'));
  }
});
