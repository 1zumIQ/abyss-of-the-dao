import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  assertNextBuildFresh,
  verifyWikiRouteRuntimeBoundaries,
  WikiRouteRuntimeBoundaryError,
} from './route-runtime-boundaries';

const temporaryRoots: string[] = [];
const reactMarkdownRuntime = 'github.com/remarkjs/react-markdown';
const preferencesUiBarrel =
  '[project]/apps/wiki/src/modules/catalog/preferences/ui/index.ts';
const runtimeChrome =
  '[project]/apps/wiki/src/modules/catalog/preferences/ui/RuntimeChrome.tsx';
const domainMigrationImport =
  '[project]/apps/wiki/src/modules/catalog/preferences/ui/DomainMigrationImport.tsx';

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
    expect(report.rootLayoutForbiddenDependencies).toEqual([]);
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

  it('rejects migration page references outside their owning route', () => {
    const leakingRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js', 'static/chunks/markdown.js'],
      rootClientModules: [
        preferencesUiBarrel,
        runtimeChrome,
        domainMigrationImport,
      ],
    });
    const missingRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js', 'static/chunks/markdown.js'],
      migrateClientModules: [runtimeChrome],
    });

    expect(() => verifyWikiRouteRuntimeBoundaries(leakingRoot)).toThrow(
      WikiRouteRuntimeBoundaryError,
    );
    expect(() => verifyWikiRouteRuntimeBoundaries(missingRoot)).toThrow(
      WikiRouteRuntimeBoundaryError,
    );
  });

  it('rejects search, Applause core, and SemVer runtimes in the root layout', () => {
    const appRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js', 'static/chunks/markdown.js'],
      rootChunkSource: [
        'github.com/oramasearch',
        'class ApplauseStore',
        'SEMVER_SPEC_VERSION',
      ].join('\n'),
    });

    expect(() => verifyWikiRouteRuntimeBoundaries(appRoot)).toThrow(
      WikiRouteRuntimeBoundaryError,
    );
  });

  it('fails when the Next build output is stale or missing', () => {
    const freshRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js'],
    });
    expect(() => assertNextBuildFresh(
      freshRoot,
      ['src', 'tooling', 'next.config.mjs'],
      '.next',
    )).not.toThrow();

    const staleRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js'],
    });
    const sourcePath = path.join(staleRoot, 'src', 'app', 'layout.tsx');
    mkdirSync(path.dirname(sourcePath), { recursive: true });
    writeFileSync(sourcePath, 'export default function RootLayout() {}');
    const future = new Date(Date.now() + 60_000);
    utimesSync(sourcePath, future, future);
    expect(() => assertNextBuildFresh(staleRoot, ['src'], '.next'))
      .toThrow(/stale/);
    expect(() => assertNextBuildFresh(staleRoot, ['src'], '.next'))
      .toThrow(/build:vercel/);
    expect(() => assertNextBuildFresh(staleRoot, ['src'], '.next', true))
      .not.toThrow();

    const missingRoot = mkdtempSync(path.join(tmpdir(), 'wiki-route-runtime-'));
    temporaryRoots.push(missingRoot);
    expect(() => assertNextBuildFresh(missingRoot, ['src'], '.next'))
      .toThrow(/is missing/);
    expect(() => assertNextBuildFresh(missingRoot, ['src'], '.next', true))
      .toThrow(/is missing/);
  });
});

function writeBuild({
  fortuneChunks,
  loreIndexChunks,
  entryChunks,
  rootClientModules = [runtimeChrome],
  migrateClientModules = [runtimeChrome, domainMigrationImport],
  rootChunkSource = 'shared client runtime',
}: {
  fortuneChunks: readonly string[];
  loreIndexChunks: readonly string[];
  entryChunks: readonly string[];
  rootClientModules?: readonly string[];
  migrateClientModules?: readonly string[];
  rootChunkSource?: string;
}): string {
  const appRoot = mkdtempSync(path.join(tmpdir(), 'wiki-route-runtime-'));
  temporaryRoots.push(appRoot);
  writeChunk(appRoot, 'static/chunks/shared.js', rootChunkSource);
  writeChunk(appRoot, 'static/chunks/markdown.js', reactMarkdownRuntime);
  writeClientManifest(appRoot, '[version]/fortunes/page', fortuneChunks);
  writeClientManifest(appRoot, '[version]/lore/page', loreIndexChunks);
  writeClientManifest(
    appRoot,
    '[version]/lore/[category]/[entry]/page',
    entryChunks,
  );
  writeClientManifest(
    appRoot,
    'page',
    ['static/chunks/shared.js'],
    rootClientModules,
  );
  writeClientManifest(
    appRoot,
    'migrate/page',
    ['static/chunks/shared.js'],
    migrateClientModules,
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
  clientModules: readonly string[] = [],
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
        JSON.stringify({
          clientModules: Object.fromEntries(clientModules.map((clientModule) => [
            clientModule,
            { id: clientModule, name: '*', chunks: [], async: false },
          ])),
          entryJSFiles: { '[project]/apps/wiki/src/app/layout': chunks },
        })
      };`,
  );
}
