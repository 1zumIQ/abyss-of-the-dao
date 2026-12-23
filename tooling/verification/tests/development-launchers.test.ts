import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

type Invocation = Readonly<{
  arguments: string[];
  origins: Record<string, string>;
  port: string;
  registry: string;
}>;

const configuredOrigin = 'http://localhost:3000';

/** Run the real CLI up to its Cloudflare process launch. */
function spawnLauncher(entry: string, arguments_: readonly string[], offset: string) {
  const target = new URL(`../../dev/${entry}.ts`, import.meta.url).href;
  const harness = `
    import childProcess from 'node:child_process';
    import { writeSync } from 'node:fs';
    import fs from 'node:fs/promises';
    import net from 'node:net';
    import { EventEmitter } from 'node:events';
    import { syncBuiltinESMExports } from 'node:module';
    import { fileURLToPath } from 'node:url';
    childProcess.spawn = (_command, args, {env}) => {
      if (!args.includes('dev:cloudflare')) return new EventEmitter();
      writeSync(1, JSON.stringify({arguments: args, port: env.DAOYUAN_WIKI_PORT, registry: env.CLOUDFLARE_DEV_REGISTRY_PATH, origins: {
        DAOYUAN_AUTH_ORIGIN: env.DAOYUAN_AUTH_ORIGIN,
        NEXT_PUBLIC_SITE_URL: env.NEXT_PUBLIC_SITE_URL,
        NEXT_PUBLIC_CANONICAL_ORIGIN: env.NEXT_PUBLIC_CANONICAL_ORIGIN,
      }}));
      process.exit(0);
    };
    childProcess.spawnSync = () => { throw new Error('Unexpected port cleanup'); };
    fs.rm = async () => { throw new Error('Unexpected artifact cleanup'); };
    net.createServer = () => {
      const server = new EventEmitter();
      server.listen = (_port, _host, ready) => { queueMicrotask(ready); return server; };
      server.close = (closed) => { queueMicrotask(closed); return server; };
      return server;
    };
    globalThis.fetch = async () => new Response('', {headers: {'x-daoyuan-zone': 'workshop'}});
    syncBuiltinESMExports();
    process.argv = [process.execPath, fileURLToPath(${JSON.stringify(target)}), ...${JSON.stringify(arguments_)}];
    await import(${JSON.stringify(target)});
  `;
  return spawnSync(process.execPath, [
    '--import', import.meta.resolve('tsx'), '--input-type=module', '--eval', harness,
  ], {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)),
    encoding: 'utf8',
    env: {
      ...process.env,
      DAOYUAN_DEV_PORT_OFFSET: offset,
      DAOYUAN_AUTH_ORIGIN: configuredOrigin,
      NEXT_PUBLIC_SITE_URL: configuredOrigin,
      NEXT_PUBLIC_CANONICAL_ORIGIN: configuredOrigin,
      CLOUDFLARE_DEV_REGISTRY_PATH: '',
    },
  });
}

/** Run the real CLI up to its Cloudflare process launch and read Turbo's invocation. */
function runLauncher(entry: string, arguments_: readonly string[], offset: string): Invocation {
  const result = spawnLauncher(entry, arguments_, offset);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as Invocation;
}

describe('Cloudflare development launchers', () => {
  it('forwards Turbo options and task arguments without consuming task flags', () => {
    const arguments_ = ['--filter=@daoyuan/wiki', '--dry-run=json', '--', '--clean'];
    const turbo = runLauncher('run-development', arguments_, '1000');
    expect(turbo.arguments).toEqual(['run', 'dev:cloudflare', ...arguments_]);
    expect(turbo.origins.DAOYUAN_AUTH_ORIGIN).toBe('http://127.0.0.1:4000');
  });

  it('maps each --zone to its App filter', () => {
    const turbo = runLauncher('run-development', ['--zone=wiki', '--zone=notifications', '--dry-run=json'], '0');
    expect(turbo.arguments).toEqual([
      'run',
      'dev:cloudflare',
      '--filter=@daoyuan/wiki',
      '--filter=@daoyuan/notification-worker',
      '--dry-run=json',
    ]);
  });

  it('gives every zone the Worker registry of its own checkout', () => {
    const turbo = runLauncher('run-development', ['--dry-run=json'], '0');
    expect(turbo.registry).toBe(fileURLToPath(new URL('../../../.wrangler/dev-registry', import.meta.url)));
  });

  it('refuses an unknown zone before any cleanup', () => {
    const result = spawnLauncher('run-development', ['--zone=nowhere', '--clean'], '0');
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain('Unknown development zone: nowhere');
    expect(result.stderr).not.toContain('Unexpected');
  });

  it.each([
    { offset: '0', port: '3000', origin: configuredOrigin },
    { offset: '1000', port: '4000', origin: 'http://127.0.0.1:4000' },
  ])('preserves or shifts auth-preview origins at offset $offset', ({ offset, port, origin }) => {
    const wiki = runLauncher('run-workshop-vinext-auth-preview', [], offset);
    expect(wiki.port).toBe(port);
    expect(wiki.origins).toEqual({
      DAOYUAN_AUTH_ORIGIN: origin,
      NEXT_PUBLIC_SITE_URL: origin,
      NEXT_PUBLIC_CANONICAL_ORIGIN: origin,
    });
  });
});

describe('kill-port', () => {
  /** Runs the CLI with a PATH that holds only the given `lsof` stand-in, or none. */
  function killPort(lsof: string | null) {
    const bin = mkdtempSync(join(tmpdir(), 'daoyuan-lsof-'));
    if (lsof !== null) writeFileSync(join(bin, 'lsof'), `#!/bin/sh\n${lsof}\n`, { mode: 0o755 });
    const { status, stdout, stderr } = spawnSync(process.execPath, [
      '--import', import.meta.resolve('tsx'), fileURLToPath(new URL('../../dev/kill-port.ts', import.meta.url)), '3999',
    ], { encoding: 'utf8', env: { ...process.env, PATH: bin } });
    return { status, stdout, stderr };
  }

  it('calls a port free only when lsof looked and found nobody', () => {
    expect(killPort('exit 1')).toMatchObject({ status: 0, stdout: expect.stringContaining('already free') });
    expect(killPort('echo "lsof: permission denied" >&2; exit 1')).toMatchObject({ status: 1, stdout: '' });
    expect(killPort(null)).toMatchObject({ status: 1, stdout: '', stderr: expect.stringContaining('not installed') });
  });
});
