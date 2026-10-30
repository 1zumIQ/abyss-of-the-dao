import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { expect, it } from 'vitest';

import { workersBuildCache } from './build-cache';

it('restores signed outputs remotely, invalidates changed inputs and builds through cache failures', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'workshop-build-cache-'));
  const artifacts = new Map<string, { body: Buffer; tag: string }>();
  let requests = 0;
  let downloads = 0;
  let unavailable = false;
  const server = createServer(async (request, response) => {
    requests += 1;
    if (unavailable) {
      response.writeHead(503).end();
      return;
    }
    const key = new URL(request.url!, 'http://localhost').pathname;
    if (request.method === 'PUT') {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      artifacts.set(key, { body: Buffer.concat(chunks), tag: String(request.headers['x-artifact-tag']) });
      response.writeHead(200).end('{}');
    } else if (request.method === 'GET' && artifacts.has(key)) {
      downloads += 1;
      const artifact = artifacts.get(key)!;
      response.writeHead(200, { 'x-artifact-tag': artifact.tag }).end(artifact.body);
    } else {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing test server address');
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    CI: 'true',
    WORKERS_CI: '1',
    DAOYUAN_ENVIRONMENT: 'preview',
    TURBO_API: `http://127.0.0.1:${address.port}`,
    TURBO_TEAM: 'workshop-preview-test',
    TURBO_CACHE_DIR: join(directory, 'inherited-cache'),
    WORKERS_BUILD_CACHE_TOKEN: 'test-token',
    TURBO_REMOTE_CACHE_SIGNATURE_KEY: 'a'.repeat(64),
    TURBO_TELEMETRY_DISABLED: '1',
  };
  const run = async (overrides: Partial<NodeJS.ProcessEnv> = {}) => {
    const env = { ...environment, ...overrides };
    const cache = workersBuildCache(env);
    // A fresh build machine has no local task result or output.
    await rm(join(directory, '.turbo'), { recursive: true, force: true });
    await rm(join(directory, 'dist'), { recursive: true, force: true });
    return promisify(execFile)(resolve(import.meta.dirname, '../../../../node_modules/.bin/turbo'), [
      'run', 'build', ...cache.arguments,
      // CI's persistent cache must not turn a remote-restoration test into a local hit.
      '--cache-dir', join(directory, '.turbo/cache'),
    ], { cwd: directory, env: cache.environment });
  };
  try {
    await writeFile(join(directory, 'package.json'), JSON.stringify({
      name: 'cache-fixture', private: true, packageManager: 'pnpm@11.6.0',
      scripts: { build: 'node build.mjs' },
    }));
    await writeFile(join(directory, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n');
    await writeFile(join(directory, 'turbo.json'), JSON.stringify({
      remoteCache: { signature: true }, tasks: { build: { outputs: ['dist/**'] } },
    }));
    await writeFile(join(directory, 'build.mjs'), [
      "import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';",
      "mkdirSync('dist');",
      "writeFileSync('dist/output', readFileSync('input'));",
    ].join('\n'));
    await writeFile(join(directory, 'input'), 'first');
    // pnpm's first task run may rewrite the lockfile and add workspace state, which this non-Git fixture hashes.
    await run();
    await run();
    expect(artifacts.size).toBeGreaterThan(0);
    const hit = await run();
    expect(hit.stdout).toContain('cache hit');
    expect(downloads).toBeGreaterThan(0);
    expect(await readFile(join(directory, 'dist/output'), 'utf8')).toBe('first');

    await writeFile(join(directory, 'input'), 'changed');
    const changed = await run();
    expect(changed.stdout).toContain('cache miss');
    expect(await readFile(join(directory, 'dist/output'), 'utf8')).toBe('changed');

    // Credentials alone cannot admit a local, GitHub CI or Production invocation.
    for (const overrides of [
      { WORKERS_CI: '' },
      { WORKERS_CI: '', GITHUB_ACTIONS: 'true' },
      { DAOYUAN_ENVIRONMENT: 'production' },
      { WORKERS_BUILD_CACHE_TOKEN: undefined, TURBO_TOKEN: 'legacy-token' },
    ] satisfies Partial<NodeJS.ProcessEnv>[]) {
      const before = requests;
      await run(overrides);
      expect(requests).toBe(before);
      expect(await readFile(join(directory, 'dist/output'), 'utf8')).toBe('changed');
    }

    unavailable = true;
    await run();
    expect(await readFile(join(directory, 'dist/output'), 'utf8')).toBe('changed');
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done()));
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);
