import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { readNeonEnv, validateTarget } from './neon-env.mjs';

process.chdir(import.meta.dirname + '/..');
const mode = process.argv[2];
const checking = mode === 'verify';
const host = '127.0.0.1';
const checks = [];

function report(line) {
  checks.push(line);
  console.log(line);
}

function checkBranch(database) {
  // No credentials on the command line or in the log. Only constant arguments
  // go through the shell so Windows can resolve neon.cmd and npx.cmd.
  const global = spawnSync('neon --version', { shell: true, stdio: 'ignore' });
  const cli = global.status === 0 ? 'neon' : 'npx --yes neon@latest';
  const result = spawnSync(cli + ' connection-string production --project-id round-block-25377032', {
    shell: true, encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'],
  });
  if (result.status !== 0) throw Error('Cannot confirm branch. Check CLI access and run neon login.');
  validateTarget(database, result.stdout.trim());
  report('Verified Neon project round-block-25377032, branch production.');
}

function prisma(action, env) {
  const result = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', action], {
    cwd: 'backend', env, stdio: 'inherit',
  });
  if (result.status !== 0) throw Error('Prisma migrate ' + action + ' failed.');
}

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, host, resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function probe(port, path, accepts) {
  const deadline = Date.now() + 180000;
  let reason = 'connection failed';
  do {
    try {
      const response = await fetch('http://' + host + ':' + port + path, {
        signal: AbortSignal.timeout(5000), redirect: 'manual',
      });
      reason = 'HTTP ' + response.status;
      if (response.status === 200 && await accepts(response)) {
        report('PASS GET ' + path + ' HTTP 200');
        return;
      }
    } catch {
      // An application may still be binding or the database may be waking up.
    }
    await delay(500);
  } while (Date.now() < deadline);
  throw Error(path + ' failed verification (' + reason + ')');
}

async function serve(apiEnv) {
  const webEnv = { ...process.env, NODE_ENV: 'production' };
  for (const key of ['DATABASE_URL', 'DATABASE_URL_UNPOOLED', 'DIRECT_URL', 'JWT_SECRET', 'NEON_API_KEY'])
    delete webEnv[key];
  const webArgs = ['node_modules/next/dist/bin/next', 'start'];
  if (checking) {
    apiEnv.NODE_ENV = 'test';
    apiEnv.ARYAM_DATABASE_CHECK = '1';
    apiEnv.JWT_SECRET = randomBytes(48).toString('hex');
    apiEnv.PORT = String(await freePort());
    webEnv.PORT = String(await freePort());
    webArgs.push('--hostname', host);
  } else {
    apiEnv.NODE_ENV = 'production';
    apiEnv.PORT = process.env.API_PORT || '4000';
    webEnv.PORT = process.env.WEB_PORT || '3000';
  }

  const api = spawn(process.execPath, ['dist/main.js'], { cwd: 'backend', env: apiEnv, stdio: 'inherit' });
  const web = spawn(process.execPath, webArgs, { cwd: 'frontend', env: webEnv, stdio: 'inherit' });
  const stop = () => { api.kill(); web.kill(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const terminated = [api, web].map((child, index) => new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => reject(Error((index ? 'Frontend' : 'API') + ' exited (' + code + ')')));
  }));
  try {
    if (checking) terminated.push(Promise.all([
      probe(apiEnv.PORT, '/api/v1/health/ready', async r => (await r.json()).ok === true),
      probe(webEnv.PORT, '/login', async r => (await r.text()).includes('Aryam')),
    ]));
    await Promise.race(terminated);
  } finally {
    stop();
  }
}

async function main() {
  const database = readNeonEnv(process.cwd());
  if (!existsSync('backend/dist/main.js') || !existsSync('frontend/.next/BUILD_ID'))
    throw Error('Run npm run build successfully before using the database.');
  const apiEnv = { ...process.env, ...database };
  if (mode === 'migrate' || checking) {
    checkBranch(database);
    prisma(checking ? 'status' : 'deploy', apiEnv);
    if (!checking) return;
    report('PASS Prisma migration status on the direct connection');
  } else if (mode !== 'start') throw Error('Expected migrate, verify or start.');
  await serve(apiEnv);
  if (checking) {
    mkdirSync('.local', { recursive: true });
    const record = [new Date().toISOString(), ...checks].join('\n') + '\n';
    writeFileSync('.local/neon-verification.log', record);
  }
}

main().catch(error => {
  console.error(error.message);
  process.exit(1);
});
