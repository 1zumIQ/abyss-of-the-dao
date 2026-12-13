import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildPublicationArtifact } from './artifact-builder';
import {
  createCoverOnlyPublicationArtifactTestFixture,
} from '@daoyuan/publication/testing/artifact-fixtures';
import { runPromise } from '@daoyuan/effect-kit/run';

const compatibilityDate = '2026-07-29';
let miniflare: Miniflare;

beforeAll(async () => {
  const bundled = await build({
    absWorkingDir: fileURLToPath(new URL('../../', import.meta.url)),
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
        "import { buildPublicationArtifact } from './artifact-builder';",
        "import { createCoverOnlyPublicationArtifactTestFixture } from '@daoyuan/publication/testing/artifact-fixtures';",
        "import { runPromise } from '@daoyuan/effect-kit/run';",
        'const worker = {',
        '  async fetch() {',
        '    const fixture = createCoverOnlyPublicationArtifactTestFixture();',
        '    const built = await runPromise(buildPublicationArtifact(fixture));',
        '    return Response.json({',
        '      artifactByteLength: built.artifactByteLength,',
        '      artifactSha256: built.artifactSha256,',
        '    });',
        '  },',
        '};',
        'export default worker;',
      ].join('\n'),
      loader: 'ts',
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
      sourcefile: 'publication-artifact-workerd-entry.ts',
    },
    tsconfig: fileURLToPath(
      new URL('../../tsconfig.json', import.meta.url),
    ),
    write: false,
  });
  const output = bundled.outputFiles[0];
  if (output === undefined) {
    throw new TypeError('Workerd publication artifact test bundle is empty');
  }
  miniflare = new Miniflare({
    workers: [{
      config: {
        name: 'publication-artifact-test',
        compatibilityDate,
        compatibilityFlags: ['nodejs_compat'],
        manifest: {
          mainModule: 'publication-artifact-workerd-entry.mjs',
          modules: {
            'publication-artifact-workerd-entry.mjs': { type: 'esm', contents: output.text },
          },
        },
      },
    }],
  });
});

afterAll(async () => {
  await miniflare?.dispose();
});

describe('publication artifact runtime portability', () => {
  it('builds the same cover artifact in Node and workerd', async () => {
    const fixture = createCoverOnlyPublicationArtifactTestFixture();
    const nodeArtifact = await runPromise(buildPublicationArtifact(fixture));
    const response = await miniflare.dispatchFetch('http://workshop.test/');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      artifactByteLength: nodeArtifact.artifactByteLength,
      artifactSha256: nodeArtifact.artifactSha256,
    });
  });
});
