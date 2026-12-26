import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

function origin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value) throw Error('Expected a bare HTTPS origin');
  return url.origin;
}

export async function release(env, send = fetch, delay = wait) {
  const api = origin(env.COOLIFY_ORIGIN) + '/api/v1';
  const targets = [
    ['API', env.COOLIFY_API_UUID, origin(env.API_ORIGIN) + '/api/v1/health/ready'],
    ['Web', env.COOLIFY_WEB_UUID, origin(env.WEB_ORIGIN) + '/login'],
  ];
  if (
    !env.COOLIFY_TOKEN ||
    !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA || '') ||
    targets.some(([, id]) => !/^[a-zA-Z0-9_-]+$/.test(id || '')) ||
    targets[0][1] === targets[1][1]
  )
    throw Error('Invalid release configuration');

  async function coolify(path, body) {
    const response = await send(api + path, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: { authorization: 'Bearer ' + env.COOLIFY_TOKEN, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw Error('Coolify request failed with HTTP ' + response.status);
    return response.json();
  }

  for (const [name, uuid, url] of targets) {
    console.log('Starting ' + name + ' deployment');
    const { deployments } = await coolify('/deploy', { uuid });
    const id = deployments?.find((d) => d.resource_uuid === uuid)?.deployment_uuid;
    if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) throw Error('Missing deployment ID');
    let finished = false;
    for (let attempt = 0; attempt < 180; attempt++) {
      await delay(5000);
      const { status, commit } = await coolify('/deployments/' + id);
      if (['failed', 'cancelled', 'canceled'].includes(status))
        throw Error(name + ' deployment ' + status);
      if (status === 'finished') {
        if (commit !== env.GITHUB_SHA)
          throw Error(name + ' deployment did not match the tested commit');
        finished = true;
        break;
      }
    }
    if (!finished) throw Error(name + ' deployment timed out');
    let ready = false;
    for (let attempt = 0; attempt < 24 && !ready; attempt++) {
      try {
        const result = await send(url, { signal: AbortSignal.timeout(5000), redirect: 'error' });
        if (result.ok)
          ready =
            name === 'API'
              ? (await result.json()).ok === true
              : (await result.text()).includes('Aryam');
      } catch {
        /* The proxy may still be updating. */
      }
      if (!ready) await delay(5000);
    }
    if (!ready) throw Error(name + ' failed public readiness check');
    console.log(name + ' passed readiness and commit checks');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await release(process.env);
}
