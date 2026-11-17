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
const markdownClientModule = '[project]/apps/wiki/src/Markdown.tsx';
const sharedClientModule = '[project]/apps/wiki/src/Shared.tsx';
const runtimeChrome =
  '[project]/apps/wiki/src/features/preferences/RuntimeChrome.tsx';
const domainMigrationImport =
  '[project]/apps/wiki/src/features/preferences/DomainMigrationImport.tsx';

/** The boundary error reporting exactly these violations, each identified by its route and rule. */
function boundaryViolations(...violations: string[]) {
  return expect.objectContaining({
    name: 'WikiRouteRuntimeBoundaryError',
    violations: violations.map((violation) => expect.stringContaining(violation)),
  });
}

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

  it('follows runtime package edges instead of emitted diagnostic text', () => {
    const appRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js', 'static/chunks/markdown.js'],
    });
    expect(() => verifyWikiRouteRuntimeBoundaries(appRoot)).not.toThrow();

    writeSource(appRoot, '../../packages/ui/src/markdown.tsx', 'export const Markdown = () => null;');
    expect(() => verifyWikiRouteRuntimeBoundaries(appRoot)).toThrow(boundaryViolations(
      '/[version]/lore/[category]/[entry] must retain',
    ));
  });

  it('rejects a transitive runtime import added to a directory client entry', () => {
    const appRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js', 'static/chunks/markdown.js'],
    });
    writeSource(appRoot, 'src/Shared.tsx', "export { Markdown } from '@fixture/ui/markdown';");
    expect(() => verifyWikiRouteRuntimeBoundaries(appRoot)).toThrow(boundaryViolations(
      '/[version]/fortunes must not include',
      '/[version]/lore must not include',
    ));
  });

  it('excludes type-only and lazy imports from initial client reachability', () => {
    const appRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js', 'static/chunks/markdown.js'],
    });
    writeSource(appRoot, 'src/Shared.tsx', [
      "export type { Markdown } from '@fixture/ui/markdown';",
      "export const loadMarkdown = () => import('@fixture/ui/markdown');",
    ].join('\n'));
    expect(() => verifyWikiRouteRuntimeBoundaries(appRoot)).not.toThrow();
  });

  it('follows generated runtime modules when TypeScript resolves their declarations', () => {
    const appRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js', 'static/chunks/markdown.js'],
    });
    const uiRoot = path.resolve(appRoot, '../../packages/ui/src');
    writeSource(uiRoot, 'markdown.tsx', "export { default as Markdown } from './generated.mjs';");
    writeSource(uiRoot, 'generated.d.mts', 'export default function Markdown(): unknown;');
    writeSource(uiRoot, 'generated.mjs', "export { default } from 'react-markdown';");
    expect(() => verifyWikiRouteRuntimeBoundaries(appRoot)).not.toThrow();
  });

  it('fails closed when an emitted project client entry cannot be analyzed', () => {
    const appRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js', 'static/chunks/markdown.js'],
    });
    rmSync(path.join(appRoot, 'src/Markdown.tsx'));
    // A plain operator error with no code; the message is the only signal of this check.
    expect(() => verifyWikiRouteRuntimeBoundaries(appRoot)).toThrow(/Missing.*client.*graph/u);
  });

  it('rejects migration page references outside their owning route', () => {
    const leakingRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js', 'static/chunks/markdown.js'],
      rootClientModules: [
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

  it.each(['src/markdown.tsx', 'package.json'])(
    'rejects a build older than shared graph input %s',
    (sharedInput) => {
      const appRoot = writeBuild({
        fortuneChunks: ['static/chunks/shared.js'],
        loreIndexChunks: ['static/chunks/shared.js'],
        entryChunks: ['static/chunks/shared.js', 'static/chunks/markdown.js'],
      });
      const sourcePath = path.resolve(appRoot, '../../packages/ui', sharedInput);
      const future = new Date(Date.now() + 60_000);
      utimesSync(sourcePath, future, future);

      expect(() => assertNextBuildFresh(appRoot, ['src', 'tooling', 'next.config.mjs']))
        .toThrow(/stale: .*packages\/ui\//u);
      expect(() => assertNextBuildFresh(appRoot, ['src'], '.next', true))
        .not.toThrow();
    },
  );

  it('ignores shared dependency installs and task cache files for build freshness', () => {
    const appRoot = writeBuild({
      fortuneChunks: ['static/chunks/shared.js'],
      loreIndexChunks: ['static/chunks/shared.js'],
      entryChunks: ['static/chunks/shared.js', 'static/chunks/markdown.js'],
    });
    const packageRoot = path.resolve(appRoot, '../../packages/ui');
    for (const relative of ['node_modules/library/index.js', '.turbo/task.json']) {
      writeSource(packageRoot, relative, '{}');
      const future = new Date(Date.now() + 60_000);
      utimesSync(path.join(packageRoot, relative), future, future);
    }
    expect(() => assertNextBuildFresh(appRoot, ['src', 'tooling', 'next.config.mjs']))
      .not.toThrow();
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
    const sourcePath = path.join(staleRoot, 'src', 'app', '[locale]', 'layout.tsx');
    mkdirSync(path.dirname(sourcePath), { recursive: true });
    writeFileSync(sourcePath, 'export default function RootLayout() {}');
    const future = new Date(Date.now() + 60_000);
    utimesSync(sourcePath, future, future);
    // Freshness failures are plain operator errors: the message says which check
    // failed and the command that fixes it.
    expect(() => assertNextBuildFresh(staleRoot, ['src'], '.next'))
      .toThrow(/stale: [\s\S]*build:vercel/u);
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
  const repositoryRoot = mkdtempSync(path.join(tmpdir(), 'wiki-route-runtime-'));
  temporaryRoots.push(repositoryRoot);
  const appRoot = path.join(repositoryRoot, 'apps', 'wiki');
  writeSource(appRoot, 'tsconfig.json', JSON.stringify({ compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler' }, include: ['src'] }));
  writeSource(appRoot, 'src/Shared.tsx', 'export const Shared = () => null;');
  writeSource(appRoot, 'src/Markdown.tsx', "export { Markdown } from '@fixture/ui/markdown';");
  writeSource(repositoryRoot, 'packages/ui/package.json', JSON.stringify({ name: '@fixture/ui', exports: { './markdown': './src/markdown.tsx' } }));
  writeSource(repositoryRoot, 'packages/ui/src/markdown.tsx', "export { default as Markdown } from 'react-markdown';");
  for (const clientModule of [runtimeChrome, domainMigrationImport]) {
    writeSource(repositoryRoot, clientModule.replace('[project]/', ''), 'export const Component = () => null;');
  }
  writeChunk(appRoot, 'static/chunks/shared.js', rootChunkSource);
  writeChunk(appRoot, 'static/chunks/markdown.js', 'minified renderer without diagnostics');
  writeClientManifest(appRoot, '[locale]/[version]/fortunes/page', fortuneChunks);
  writeClientManifest(appRoot, '[locale]/[version]/lore/page', loreIndexChunks);
  writeClientManifest(
    appRoot,
    '[locale]/[version]/lore/[category]/[entry]/page',
    entryChunks,
  );
  writeClientManifest(
    appRoot,
    '[locale]/page',
    ['static/chunks/shared.js'],
    rootClientModules,
  );
  writeClientManifest(
    appRoot,
    '[locale]/migrate/page',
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
  clientModules: readonly string[] = chunks.includes('static/chunks/markdown.js')
    ? [sharedClientModule, markdownClientModule]
    : [sharedClientModule],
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
          entryJSFiles: { '[project]/apps/wiki/src/app/[locale]/layout': chunks },
        })
      };`,
  );
}

function writeSource(root: string, relative: string, source: string): void {
  const pathname = path.join(root, relative);
  mkdirSync(path.dirname(pathname), { recursive: true });
  writeFileSync(pathname, source);
}
