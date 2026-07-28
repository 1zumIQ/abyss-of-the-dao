import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  verifyWikiRouteRuntimeBoundaries,
  WikiRouteRuntimeBoundaryError,
} from './route-runtime-boundaries';

const temporaryRoots: string[] = [];
const reactMarkdownRuntime = 'github.com/remarkjs/react-markdown';

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('Wiki production route runtime boundaries', () => {
  it('keeps Markdown out of directory routes while retaining the Lore entry renderer', () => {
    const appRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js', 'static/chunks/markdown.js'],
    });

    const report = verifyWikiRouteRuntimeBoundaries(appRoot);

    expect(report.routes).toEqual([
      {
        pathname: '/[version]/fortunes',
        initialChunkCount: 1,
        includesReactMarkdown: false,
      },
      {
        pathname: '/[version]/lore',
        initialChunkCount: 1,
        includesReactMarkdown: false,
      },
      {
        pathname: '/[version]/lore/[category]/[entry]',
        initialChunkCount: 2,
        includesReactMarkdown: true,
      },
    ]);
  });

  it('rejects both leakage and removal of the required Markdown runtime', () => {
    const leakingRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/markdown.js'],
      entryChunks: ['static/chunks/markdown.js'],
    });
    const missingRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js'],
    });

    expect(() => verifyWikiRouteRuntimeBoundaries(leakingRoot)).toThrow(
      WikiRouteRuntimeBoundaryError,
    );
    expect(() => verifyWikiRouteRuntimeBoundaries(missingRoot)).toThrow(
      WikiRouteRuntimeBoundaryError,
    );
  });
});

function writeBuild({
  fortuneChunks,
  loreIndexChunks,
  entryChunks,
}: {
  fortuneChunks: readonly string[];
  loreIndexChunks: readonly string[];
  entryChunks: readonly string[];
}): string {
  const appRoot = mkdtempSync(path.join(tmpdir(), 'wiki-route-runtime-'));
  temporaryRoots.push(appRoot);
  writeChunk(appRoot, 'static/chunks/shared.js', 'shared client runtime');
  writeChunk(appRoot, 'static/chunks/markdown.js', reactMarkdownRuntime);
  writeClientManifest(appRoot, '[version]/fortunes/page', fortuneChunks);
  writeClientManifest(appRoot, '[version]/lore/page', loreIndexChunks);
  writeClientManifest(
    appRoot,
    '[version]/lore/[category]/[entry]/page',
    entryChunks,
  );
  return appRoot;
}

function writeChunk(appRoot: string, chunk: string, source: string): void {
  const pathname = path.join(appRoot, '.next', chunk);
  mkdirSync(path.dirname(pathname), { recursive: true });
  writeFileSync(pathname, source);
}

function writeClientManifest(
  appRoot: string,
  route: string,
  chunks: readonly string[],
): void {
  const pathname = path.join(
    appRoot,
    '.next',
    'server',
    'app',
    `${route}_client-reference-manifest.js`,
  );
  mkdirSync(path.dirname(pathname), { recursive: true });
  writeFileSync(
    pathname,
    'globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};\n'
      + `globalThis.__RSC_MANIFEST["/${route}"] = ${
        JSON.stringify({ entryJSFiles: { '[project]/apps/wiki/src/app/layout': chunks } })
      };`,
  );
}
