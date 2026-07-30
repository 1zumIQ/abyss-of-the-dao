import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
const root = resolve(import.meta.dirname, '../..');
const flagName = 'DAOYUAN_ENABLE_AGENT_FRIENDLY';
const inspectRewrites = [
  "import config from './next.config.mjs';",
  'process.stdout.write(JSON.stringify(await config.rewrites()));',
].join(' ');

function runWithFlag(value: string | undefined) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
  };
  if (value === undefined) delete env[flagName];
  else env[flagName] = value;

  return spawnSync(process.execPath, ['--input-type=module', '--eval', inspectRewrites], {
    cwd: root,
    encoding: 'utf8',
    env,
  });
}

describe('agent-friendly Next build configuration', () => {
  it('keeps the precise negotiation rewrites when enabled', () => {
    const result = runWithFlag('true');

    expect(result.status).toBe(0);
    const rewrites = JSON.parse(result.stdout ?? '') as { beforeFiles: Array<{ destination: string }> };
    expect(rewrites.beforeFiles.map((rewrite) => rewrite.destination)).toEqual([
      '/md/negotiated/:version/characters/:name',
      '/md/negotiated/:version/lore/:category/:entry',
    ]);
  });

  it('omits negotiation rewrites when disabled', () => {
    const result = runWithFlag('false');

    expect(result.status).toBe(0);
    const rewrites = JSON.parse(result.stdout ?? '') as { beforeFiles: unknown[] };
    expect(rewrites.beforeFiles).toEqual([]);
  });

  it('fails configuration loading for an invalid value', () => {
    const result = runWithFlag('enabled');

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(flagName);
  });
});
