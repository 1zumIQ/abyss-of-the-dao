// @vitest-environment node

import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { prepareSentrySourceMaps, readSentryUploadConfiguration } from '@daoyuan/cli/sentry';

describe('Sentry release artifacts', () => {
  it.each([false, true])('copies matching Debug IDs and retains maps only for server artifacts (retain: %s)', async (retainSourceMaps) => {
    const root = await mkdtemp(join(tmpdir(), 'sentry-worker-maps-'));
    try {
      const output = join(root, 'server');
      const artifacts = join(root, 'private');
      await build({
        stdin: { contents: 'export function fail() { throw new Error("verification"); }', sourcefile: 'worker.ts' },
        outfile: join(output, 'index.js'), format: 'esm', minify: true,
        sourcemap: retainSourceMaps ? true : 'external',
      });
      await prepareSentrySourceMaps(output, artifacts, { retainSourceMaps });
      const source = await readFile(join(output, 'index.js'), 'utf8');
      const map = await readFile(join(artifacts, 'index.js.map'), 'utf8');
      expect(source).toContain(JSON.parse(map).debugId);
      expect(await readFile(join(artifacts, 'index.js'), 'utf8')).toBe(source);
      if (retainSourceMaps) {
        expect(source).toContain('sourceMappingURL=index.js.map');
        expect(await readFile(join(output, 'index.js.map'), 'utf8')).toBe(map);
      } else expect(await readdir(output)).toEqual(['index.js']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('selects deployment destinations and reads upload credentials from the process before the file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sentry-upload-config-'));
    try {
      await writeFile(join(root, '.env.sentry-build-plugin'), 'SENTRY_AUTH_TOKEN=file-token\n');
      expect(await readSentryUploadConfiguration(root, 'preview', { SENTRY_AUTH_TOKEN: 'test-token' }))
        .toEqual({ org: 'mayuworld', project: 'daoyuan-workshop-preview', authToken: 'test-token' });
      expect(await readSentryUploadConfiguration(root, 'production', {}))
        .toEqual({ org: 'mayuworld', project: 'daoyuan-workshop', authToken: 'file-token' });
      await expect(readSentryUploadConfiguration(root, 'preview', { SENTRY_AUTH_TOKEN: '' }))
        .rejects.toThrow('SENTRY_AUTH_TOKEN is required');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
