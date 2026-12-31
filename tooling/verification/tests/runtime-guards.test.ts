import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { developmentPort, developmentZones } from '@daoyuan/config/development-ports';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const rootPackage = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as Readonly<{
  devEngines: { runtime: { version: string } };
  scripts?: Readonly<Record<string, string>>;
}>;

/**
 * Runs a command to completion without blocking the worker, so independent
 * processes a test starts run side by side.
 */
function runProcess(command: string, args: readonly string[], cwd: string): Promise<Readonly<{
  status: number | null;
  stdout: string;
  stderr: string;
}>> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (status) => resolvePromise({ status, stdout, stderr }));
  });
}

// The guards run before anything else the commands load, so their cache key
// holds the guards, the starters and the root manifest, not what they go on to read.
describe('Node.js runtime guards', () => {
  it('stops verification and Cloudflare builds under a different Node.js version', async () => {
    const fixture = mkdtempSync(resolve(tmpdir(), 'daoyuan-check-runtime-'));
    const guard = 'tooling/workers-builds/src/node-runtime.mjs';
    const expectedVersion = '0.0.0';
    try {
      mkdirSync(dirname(resolve(fixture, guard)), { recursive: true });
      copyFileSync(resolve(root, guard), resolve(fixture, guard));
      writeFileSync(resolve(fixture, 'package.json'), JSON.stringify({
        ...rootPackage,
        devEngines: { runtime: { name: 'node', version: expectedVersion, onFail: 'download' } },
      }));

      // Each entry is its own pnpm run; they start together.
      const scripts = ['check', 'check:test', 'check:affected', 'check:related', 'check:quick', 'check:ci', 'test', 'verify:local', 'build'];
      const results = await Promise.all(scripts.map((script) => runProcess('pnpm', ['-s', 'run', script], fixture)));
      for (const [index, result] of results.entries()) {
        const script = scripts[index]!;
        expect(result.status, script).toBe(1);
        expect(result.stderr, script).toContain(`requires Node.js ${expectedVersion}`);
        expect(result.stderr, script).toContain(`pnpm runtime set node ${expectedVersion}`);
      }
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  const expectedNodeVersion = rootPackage.devEngines.runtime.version;

  // Each starter runs in its own Node.js process, with its App's TSX loader.
  it.concurrent.for([
    'apps/wiki/tooling/build/workers-builds.ts',
    'apps/workshop/tooling/build/workers-builds.ts',
    'apps/check-ip/tooling/build/workers-builds.ts',
    'apps/notification-worker/tooling/build/workers-builds.ts',
    'apps/og-worker/tooling/build/workers-builds.ts',
  ])('stops the hosted Workers Builds starter before it reads its action under a different Node.js version', async (starter, { expect }) => {
    const pathname = resolve(root, starter);
    const app = resolve(dirname(pathname), '../..');
    const tsx = pathToFileURL(createRequire(resolve(app, 'package.json')).resolve('tsx')).href;
    const program = [
      "Object.defineProperty(process.versions, 'node', { value: '0.0.0' });",
      `process.argv[1] = ${JSON.stringify(pathname)};`,
      `void import(${JSON.stringify(pathToFileURL(pathname).href)});`,
    ].join(' ');
    const result = await runProcess(process.execPath, ['--import', tsx, '--eval', program], app);

    expect(result.status, starter).toBe(1);
    expect(`${result.stdout}${result.stderr}`, starter)
      .toContain(`Workers Build requires Node.js ${expectedNodeVersion}. Found 0.0.0`);
  });
});

describe('the background service script', () => {
  const services = (offset: string, ...args: readonly string[]) => runProcess('env', [
    `DAOYUAN_DEV_PORT_OFFSET=${offset}`, 'bash', 'tooling/agent-environment/services.sh', ...args,
  ], root);

  it('probes every zone at the port the launcher gives it', async () => {
    const { status, stdout } = await services('20000', 'status');
    expect(status).toBe(0);
    const env = { DAOYUAN_DEV_PORT_OFFSET: '20000' };
    expect(stdout.trim().split('\n').slice(1).map((line) => line.replace(/ (?:un)?(?:ready|available) /u, ' ')))
      .toEqual(developmentZones.map((zone) => `${zone} http://127.0.0.1:${developmentPort(zone, env)}`));
  });

  it('refuses an offset the launcher refuses and an unknown zone before starting anything', async () => {
    const [offset, zone] = await Promise.all([services('abc', 'start'), services('0', 'start', '--zone=nowhere')]);
    expect([offset.status, zone.status]).toEqual([1, 1]);
    expect(offset.stderr).toContain('DAOYUAN_DEV_PORT_OFFSET');
    expect(zone.stderr).toContain('unknown zone: nowhere');
  });
});
