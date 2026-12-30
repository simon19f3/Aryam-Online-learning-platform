import test from 'node:test';
import assert from 'node:assert/strict';

// Import the same config Vercel evaluates at build time. No network requests.
test('route web and API traffic to the VPS without caching private responses', async () => {
  const saved = process.env.ARYAM_ORIGIN;
  try {
    process.env.ARYAM_ORIGIN = 'https://srv123.hstgr.cloud';
    const { config } = await import('../vercel/vercel.ts?valid');
    assert.deepEqual(config.rewrites, [
      { source: '/:path*', destination: 'https://srv123.hstgr.cloud/:path*' },
    ]);
    assert.equal(config.headers[0].source, '/api/:path*');
    assert.equal(config.headers[0].headers[0].value, 'private, no-store');
    for (const [i, bad] of [
      '', 'http://srv123.hstgr.cloud', 'https://example.vercel.app',
      'https://srv123.hstgr.cloud.evil.test', 'https://srv123.hstgr.cloud/extra',
    ].entries()) {
      process.env.ARYAM_ORIGIN = bad;
      await assert.rejects(import('../vercel/vercel.ts?invalid=' + i), /ARYAM_ORIGIN/);
    }
  } finally {
    if (saved === undefined) delete process.env.ARYAM_ORIGIN;
    else process.env.ARYAM_ORIGIN = saved;
  }
});
