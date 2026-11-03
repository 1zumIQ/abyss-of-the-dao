import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { wikiRuntimeEnvironment } from './provision';

describe('wikiRuntimeEnvironment', () => {
  it('reports invalid variables by name only and leaves process.env untouched', async () => {
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-verify-env-'));
    try {
      fs.writeFileSync(path.join(workspaceRoot, '.env.production'), [
        'DAOYUAN_WIKI_PLATFORM_PROVIDER=cloudflare',
        'KV_REST_API_URL=not-a-url-sentinel',
      ].join('\n'));
      const before = { ...process.env };
      const loaded = await wikiRuntimeEnvironment.load({
        workspaceRoot,
        repositoryRoot: workspaceRoot,
        environment: {},
        log: () => undefined,
        signal: new AbortController().signal,
      });
      const issues = wikiRuntimeEnvironment.validate(loaded.environment);

      expect(loaded.loadedEnvFiles).toEqual(['.env.production']);
      expect(issues.map(({ variable }) => variable)).toContain('KV_REST_API_URL');
      expect(JSON.stringify(issues)).not.toContain('not-a-url-sentinel');
      expect(process.env).toEqual(before);
    } finally {
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});
