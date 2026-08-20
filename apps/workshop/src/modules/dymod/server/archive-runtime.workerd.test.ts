import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildDymodArchive } from './archive-builder';
import { createDymodTestBuild } from './archive-test-fixtures';

const compatibilityDate = '2026-07-29';
let miniflare: Miniflare;

beforeAll(async () => {
  const bundled = await build({
    absWorkingDir: fileURLToPath(new URL('../../../../', import.meta.url)),
    bundle: true,
    conditions: ['cloudflare', 'react-server', 'workerd'],
    external: ['node:*'],
    format: 'esm',
    logLevel: 'silent',
    platform: 'browser',
    plugins: [{
      name: 'empty-server-only-marker',
      setup(esbuild) {
        // esbuild delegates filters to Go's regexp engine, which rejects /u.
        esbuild.onResolve({ filter: new RegExp('^server-only$') }, () => ({
          namespace: 'empty-server-only-marker',
          path: 'server-only',
        }));
        esbuild.onLoad(
          { filter: new RegExp('.*'), namespace: 'empty-server-only-marker' },
          () => ({ contents: 'export {};', loader: 'js' }),
        );
      },
    }],
    stdin: {
      contents: [
        "import { buildDymodArchive } from './archive-builder';",
        "import { createDymodTestBuild } from './archive-test-fixtures';",
        'const worker = {',
        '  async fetch() {',
        '    const fixture = createDymodTestBuild({ assetCount: 1 });',
        '    const built = await buildDymodArchive(fixture.input, fixture.options);',
        '    return Response.json({',
        '      artifactByteLength: built.artifactBytes.byteLength,',
        '      artifactSha256: built.artifactSha256,',
        '    });',
        '  },',
        '};',
        'export default worker;',
      ].join('\n'),
      loader: 'ts',
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
      sourcefile: 'archive-workerd-entry.ts',
    },
    tsconfig: fileURLToPath(
      new URL('../../../../tsconfig.cloudflare.json', import.meta.url),
    ),
    write: false,
  });
  const output = bundled.outputFiles[0];
  if (output === undefined) throw new TypeError('Workerd artifact test bundle is empty');
  miniflare = new Miniflare({
    compatibilityDate,
    compatibilityFlags: ['nodejs_compat'],
    modules: [{
      type: 'ESModule',
      path: 'dymod-archive-workerd-entry.mjs',
      contents: output.text,
    }],
  });
});

afterAll(async () => {
  await miniflare?.dispose();
});

describe('Dymod archive runtime portability', () => {
  it('builds the same hostile-reader-verified artifact in Node and workerd', async () => {
    const fixture = createDymodTestBuild({ assetCount: 1 });
    const nodeArtifact = await buildDymodArchive(fixture.input, fixture.options);
    const response = await miniflare.dispatchFetch('http://workshop.test/');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      artifactByteLength: nodeArtifact.artifactBytes.byteLength,
      artifactSha256: nodeArtifact.artifactSha256,
    });
  });
});
