import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const flagName = 'DAOYUAN_ENABLE_AGENT_FRIENDLY';
const loadNextConfig = "await import('./next.config.mjs');";

function loadConfigWithFlag(value: string) {
  return spawnSync(process.execPath, ['--input-type=module', '--eval', loadNextConfig], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
      [flagName]: value,
    },
  });
}

describe('agent-friendly build configuration', () => {
  it('accepts the enabled build configuration', () => {
    const result = loadConfigWithFlag('true');

    expect(result.status).toBe(0);
  });

  it('accepts the disabled build configuration', () => {
    const result = loadConfigWithFlag('false');

    expect(result.status).toBe(0);
  });

  it('rejects an invalid build configuration', () => {
    const result = loadConfigWithFlag('enabled');

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(flagName);
  });
});
