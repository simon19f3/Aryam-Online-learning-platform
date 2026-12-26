import { test } from 'node:test';
import assert from 'node:assert/strict';
import { release } from './coolify.mjs';
const env = {
  COOLIFY_ORIGIN: 'https://control.example.test',
  COOLIFY_TOKEN: 'test-only',
  API_ORIGIN: 'https://api.example.test',
  WEB_ORIGIN: 'https://web.example.test',
  COOLIFY_API_UUID: 'app1',
  COOLIFY_WEB_UUID: 'app2',
  GITHUB_SHA: 'a'.repeat(40),
};
const tick = async () => {};
function fixture(status = 'finished', commit = env.GITHUB_SHA, ready = true) {
  const calls = [];
  return {
    calls,
    send: async (url, options) => {
      calls.push(url);
      assert.equal(options.redirect, 'error');
      if (url.startsWith(env.COOLIFY_ORIGIN)) {
        assert.equal(options.headers.authorization, 'Bearer test-only');
        if (options.method === 'POST') {
          const { uuid } = JSON.parse(options.body);
          return Response.json({
            deployments: [{ resource_uuid: uuid, deployment_uuid: uuid + '-deploy' }],
          });
        }
        return Response.json({ status, commit });
      }
      assert.equal(options.headers, undefined);
      return url.startsWith(env.API_ORIGIN) ? Response.json({ ok: ready }) : new Response('Aryam');
    },
  };
}
test('orders deployments and keeps the token off public probes', async () => {
  const { send, calls } = fixture();
  await release(env, send, tick);
  assert.equal(calls.length, 6);
  assert.equal(calls[2], env.API_ORIGIN + '/api/v1/health/ready');
  assert.equal(calls[5], env.WEB_ORIGIN + '/login');
});
for (const [reason, params] of [
  ['failure', ['failed']],
  ['commit mismatch', ['finished', 'incorrect']],
  ['failed readiness', ['finished', env.GITHUB_SHA, false]],
  ['timeout', ['in_progress']],
])
  test('stops before frontend on ' + reason, async () => {
    const { send, calls } = fixture(...params);
    await assert.rejects(release(env, send, tick));
    assert.equal(calls.filter((c) => c.endsWith('/deploy')).length, 1);
  });
test('rejects insecure or incomplete configuration before deployment', async () => {
  for (const change of [
    { COOLIFY_ORIGIN: 'http://control.example.test' },
    { COOLIFY_TOKEN: '' },
    { WEB_ORIGIN: '' },
  ]) {
    const { calls, send } = fixture();
    await assert.rejects(release({ ...env, ...change }, send, tick));
    assert.equal(calls.length, 0);
  }
});
