import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

// Neon CLI updates an existing .env in preference to .env.local. Use one file
// for both URLs so a leftover development DIRECT_URL cannot redirect migrations.
export function readNeonEnv(root) {
  const path = ['.env', '.env.local'].map(name => join(root, name)).find(existsSync);
  if (!path) throw Error('Missing root .env or .env.local. Run neon init and neon deploy first.');
  const { DATABASE_URL, DATABASE_URL_UNPOOLED } = parseEnv(readFileSync(path, 'utf8'));
  if (!DATABASE_URL || !DATABASE_URL_UNPOOLED)
    throw Error('Run neon env pull to obtain both DATABASE_URL and DATABASE_URL_UNPOOLED.');
  return { DATABASE_URL, DIRECT_URL: DATABASE_URL_UNPOOLED };
}

function connection(value) {
  const url = URL.parse(value);
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname.endsWith('.neon.tech') || !url.username || !url.password ||
      url.pathname.length < 2 || !['require', 'verify-full'].includes(url.searchParams.get('sslmode')))
    throw Error('Expected a TLS-enabled Neon Postgres connection string.');
  return url;
}

export function validateTarget(env, productionUrl) {
  const direct = connection(env.DIRECT_URL);
  const pooled = connection(env.DATABASE_URL);
  const expected = connection(productionUrl);
  if (direct.host !== expected.host || direct.pathname !== expected.pathname ||
      direct.hostname.includes('-pooler.') ||
      pooled.host !== direct.host.replace('.', '-pooler.') ||
      pooled.pathname !== direct.pathname || pooled.username !== direct.username ||
      pooled.searchParams.get('schema') !== direct.searchParams.get('schema'))
    throw Error('Database URLs do not match the production target. Check the Neon link and pull again.');
}
