// Run against a disposable test deployment only.
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { AccessToken } from 'livekit-server-sdk';
import { readFile, readdir } from 'node:fs/promises';
const url = 'http://localhost:4000/api/v1';
assert.equal(process.env.NODE_ENV, 'test');
const db = new PrismaClient();
const password = 'Test-pass-' + randomUUID();
async function call(path, token, body, method = body ? 'POST' : 'GET', expected = [200, 201]) {
  const res = await fetch(url + path, {
    method,
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  assert.ok(expected.includes(res.status), path + ' returned ' + res.status);
  return text ? JSON.parse(text) : null;
}
async function hook(event, expected = 201, signed = true) {
  const body = JSON.stringify(event),
    key = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, { ttl: 60 });
  key.sha256 = createHash('sha256').update(body).digest('base64');
  const res = await fetch(url + '/webhooks/livekit', {
    method: 'POST',
    body,
    headers: {
      'content-type': 'application/webhook+json',
      authorization: signed ? await key.toJwt() : 'invalid',
    },
  });
  assert.equal(res.status, expected, 'Webhook status');
}
async function testRotation() {
  const r = await fetch(url + '/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }),
  });
  assert.equal(r.status, 201);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const rotate = (origin) =>
    fetch(url + '/auth/refresh', { method: 'POST', headers: { cookie, origin, 'x-aryam': '1' } });
  assert.equal((await rotate('https://untrusted.invalid')).status, 403);
  const statuses = await Promise.all(
    [1, 2].map(async () => (await rotate('http://localhost:3000')).status),
  );
  assert.deepEqual(statuses.sort(), [201, 401]);
}
const login = async (email, password) =>
  (await call('/auth/login', '', { email, password })).accessToken;
async function register() {
  const email = randomUUID() + '@example.test';
  await call('/auth/register', '', { fullName: 'Test student', email, password, ageCategory: 'ADULT' });
  for (let attempt = 0; attempt < 25; attempt++) {
    for (const file of await readdir('.local').catch(() => [])) {
      if (!file.endsWith('.txt')) continue;
      const msg = await readFile('.local/' + file, 'utf8');
      if (msg.startsWith(email)) {
        await call('/auth/verify-email', '', { token: msg.split('#')[1] });
        return login(email, password);
      }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw Error('Missing development email');
}
try {
  await testRotation();
  const admin = await login(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
  const [a, b] = await Promise.all([register(), register()]);
  const group = await call('/groups', admin, {
    name: randomUUID(),
    category: 'Strings',
    description: 'Testing',
    introduction: 'Welcome',
  });
  await call('/admin/students', a, undefined, 'GET', [403]);
  await call('/groups', a, { name: 'Forbidden' }, 'POST', [403]);
  const rows = await call('/admin/meeting-series', admin, {
    title: 'Live lesson',
    groupId: group.id,
    weeks: 2,
    startTime: new Date(Date.now() + 60000),
    endTime: new Date(Date.now() + 1800000),
    capacity: 1,
  });
  assert.notEqual(rows[0].roomName, rows[1].roomName);
  const id = rows[0].id,
    path = '/meetings/' + id;
  const requests = await Promise.all([a, b].map((t) => call(path + '/requests', t, {})));
  assert.equal((await call(path + '/requests', a, {})).id, requests[0].id);
  const otherAdmin = await login(process.env.SECOND_ADMIN_EMAIL, process.env.SECOND_ADMIN_PASSWORD);
  await Promise.all(
    requests.map((r, i) =>
      call('/admin/requests/' + r.id + '/approve', i ? otherAdmin : admin, {}, 'POST', [201, 400, 409]),
    ),
  );
  assert.equal(await db.joinRequest.count({ where: { meetingId: id, status: 'APPROVED' } }), 1);
  const winner = (await call(path + '/requests/me', a)).status === 'APPROVED' ? a : b;
  await call(path + '/token', winner, {}, 'POST', [403]);
  await call('/admin' + path + '/start', admin, {});
  await call(path + '/token', winner === a ? b : a, {}, 'POST', [403]);
  const grant = await call(path + '/token', winner, {});
  const claims = JSON.parse(Buffer.from(grant.token.split('.')[1], 'base64url'));
  assert.equal(claims.video.canPublishData, false);
  assert.ok(!claims.video.canPublishSources.includes('screen_share'));
  const joined = {
    id: randomUUID(),
    event: 'participant_joined',
    createdAt: Math.floor(Date.now() / 1000),
    room: { name: rows[0].roomName },
    participant: {
      identity: claims.sub,
      sid: 'PA_' + randomUUID(),
      metadata: claims.metadata,
      joinedAt: Math.floor(Date.now() / 1000),
    },
  };
  await hook(joined, 401, false);
  await hook(joined);
  await hook(joined);
  assert.equal((await call('/admin' + path + '/connections', admin)).length, 1);
  const [person] = await call(path + '/participants', winner);
  assert.equal(person.userIdRef.email, undefined);
  await call(path + '/messages', winner, { message: 'Group practice' });
  await call(path + '/messages', winner, { message: 'Private', recipientId: 'other' }, 'POST', [400]);
  await call(path + '/messages', winner === a ? b : a, undefined, 'GET', [403]);
  await call(path + '/request-assistance', winner, {});
  assert.ok((await call('/admin/reports', otherAdmin)).some((r) => r.meetingId === id));
  await hook({ ...joined, id: randomUUID(), event: 'participant_left' });
  await hook({ ...joined, id: randomUUID() });
  assert.ok((await call('/admin' + path + '/connections', admin))[0].leftAt);
  const approved = await call(path + '/requests/me', winner);
  await call('/admin/requests/' + approved.id + '/revoke', admin, {});
  await call(path + '/token', winner, {}, 'POST', [403]);
  await call('/admin' + path + '/end', admin, {});
  assert.equal(await db.joinRequest.count({ where: { meetingId: id, status: 'EXPIRED' } }), 2);
  const student = await call('/users/me', a);
  await call('/admin/students/' + student.id + '/suspend', admin, {});
  await call('/users/me', a, undefined, 'GET', [401]);
  console.log('Registration, concurrent approval, token and suspension checks passed');
} finally {
  await db.$disconnect();
}
