import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { buildImportGraph, type ImportGraph } from '@daoyuan/verification/module-boundaries/graph';

const clientReferenceManifestSchema = z.object({
  clientModules: z.record(z.string(), z.unknown()),
  entryJSFiles: z.record(z.string(), z.array(z.string())),
}).passthrough();

const PREFERENCES_UI_BARREL_CLIENT_MODULE =
  '[project]/apps/wiki/src/modules/catalog/preferences/ui/index.ts';
const RUNTIME_CHROME_CLIENT_MODULE =
  '[project]/apps/wiki/src/modules/catalog/preferences/ui/RuntimeChrome.tsx';
const DOMAIN_MIGRATION_IMPORT_CLIENT_MODULE =
  '[project]/apps/wiki/src/modules/catalog/preferences/ui/DomainMigrationImport.tsx';
const ROOT_LAYOUT_ENTRY = '[project]/apps/wiki/src/app/[locale]/layout';
const rootLayoutForbiddenMarkers = [
  {
    dependency: 'Orama',
    patterns: ['orama/orama', '@orama+orama', 'github.com/oramasearch'],
  },
  {
    dependency: 'ApplauseStore',
    patterns: ['class ApplauseStore', 'ApplauseStore='],
  },
  {
    dependency: 'SemVer',
    patterns: [
      'SEMVER_SPEC_VERSION',
      'github.com/npm/node-semver',
      'node_modules/semver',
    ],
  },
] as const;

const routeRuntimeExpectations = [
  {
    manifestRoute: '[locale]/[version]/fortunes/page',
    pathname: '/[version]/fortunes',
    includesReactMarkdown: false,
  },
  {
    manifestRoute: '[locale]/[version]/lore/page',
    pathname: '/[version]/lore',
    includesReactMarkdown: false,
  },
  {
    manifestRoute: '[locale]/[version]/lore/[category]/[entry]/page',
    pathname: '/[version]/lore/[category]/[entry]',
    includesReactMarkdown: true,
  },
] as const;

const preferencesUiClientReferenceExpectations = [
  {
    manifestRoute: '[locale]/page',
    pathname: '/',
    required: [RUNTIME_CHROME_CLIENT_MODULE],
    forbidden: [
      PREFERENCES_UI_BARREL_CLIENT_MODULE,
      DOMAIN_MIGRATION_IMPORT_CLIENT_MODULE,
    ],
  },
  {
    manifestRoute: '[locale]/migrate/page',
    pathname: '/migrate',
    required: [
      RUNTIME_CHROME_CLIENT_MODULE,
      DOMAIN_MIGRATION_IMPORT_CLIENT_MODULE,
    ],
    forbidden: [PREFERENCES_UI_BARREL_CLIENT_MODULE],
  },
] as const;

export type WikiRouteRuntimeMeasurement = Readonly<{
  pathname: string;
  initialChunkCount: number;
  /** Static source reachability from emitted client entries, not tree-shaken byte size. */
  includesReactMarkdown: boolean;
}>;

export type WikiRouteRuntimeBoundaryReport = Readonly<{
  routes: readonly WikiRouteRuntimeMeasurement[];
  rootLayoutForbiddenDependencies: readonly Readonly<{
    chunk: string;
    dependency: 'ApplauseStore' | 'Orama' | 'SemVer';
  }>[];
}>;

export class WikiRouteRuntimeBoundaryError extends Error {
  readonly violations: readonly string[];

  constructor(violations: readonly string[], options?: ErrorOptions) {
    super([
      'Wiki production route runtime boundaries failed:',
      ...violations.map((violation) => `- ${violation}`),
    ].join('\n'), options);
    this.name = 'WikiRouteRuntimeBoundaryError';
    this.violations = violations;
  }
}

function readWikiRouteRuntimeBoundaryReport(
  appRoot: string,
  distDir = '.next',
): WikiRouteRuntimeBoundaryReport {
  const buildRoot = resolveProjectLocalBuildRoot(appRoot, distDir);
  const graph = buildWikiClientImportGraph(appRoot);
  const routes = routeRuntimeExpectations.map((expectation) => (
    readRouteRuntimeMeasurement(buildRoot, expectation, graph)
  ));
  return Object.freeze({
    routes: Object.freeze(routes),
    rootLayoutForbiddenDependencies: Object.freeze(
      readRootLayoutForbiddenDependencies(buildRoot),
    ),
  });
}

export function verifyWikiRouteRuntimeBoundaries(
  appRoot: string,
  distDir = '.next',
): WikiRouteRuntimeBoundaryReport {
  const report = readWikiRouteRuntimeBoundaryReport(appRoot, distDir);
  const runtimeViolations = report.routes.flatMap((measurement, index) => {
    const expectation = routeRuntimeExpectations[index];
    if (measurement.includesReactMarkdown === expectation.includesReactMarkdown) {
      return [];
    }
    return expectation.includesReactMarkdown
      ? [`${measurement.pathname} must retain the react-markdown runtime`]
      : [`${measurement.pathname} must not include the react-markdown runtime`];
  });
  const clientReferenceViolations = readPreferencesUiClientReferenceViolations(
    resolveProjectLocalBuildRoot(appRoot, distDir),
  );
  const violations = [...runtimeViolations, ...clientReferenceViolations];
  violations.push(...report.rootLayoutForbiddenDependencies.map((violation) => (
    `root layout initial JS contains ${violation.dependency} (${violation.chunk})`
  )));

  if (violations.length > 0) {
    throw new WikiRouteRuntimeBoundaryError(violations);
  }
  return report;
}

export function formatWikiRouteRuntimeBoundaryReport(
  report: WikiRouteRuntimeBoundaryReport,
): string {
  return [
    'Wiki production route runtime boundaries (emitted client-entry dependency reachability):',
    `- root layout forbidden dependencies: ${
      report.rootLayoutForbiddenDependencies.length === 0
        ? 'none'
        : report.rootLayoutForbiddenDependencies.map((violation) => (
          `${violation.dependency} (${violation.chunk})`
        )).join(', ')
    }`,
    ...report.routes.map((route) => (
      `- ${route.pathname}: react-markdown ${
        route.includesReactMarkdown ? 'present' : 'absent'
      } (${route.initialChunkCount} initial chunks)`
    )),
  ].join('\n');
}

function buildWikiClientImportGraph(appRoot: string): ImportGraph {
  const repositoryRoot = path.resolve(appRoot, '../..');
  return buildImportGraph({
    projectRoot: repositoryRoot,
    tsconfigPath: path.resolve(appRoot, 'tsconfig.json'),
    sourceRoots: [path.resolve(appRoot, 'src'), 'packages'],
  });
}

function readRootLayoutForbiddenDependencies(
  buildRoot: string,
): WikiRouteRuntimeBoundaryReport['rootLayoutForbiddenDependencies'] {
  const manifestPath = path.join(
    buildRoot,
    'server',
    'app',
    '[locale]',
    'page_client-reference-manifest.js',
  );
  const manifest = parseClientReferenceManifest(manifestPath);
  const chunks = manifest.entryJSFiles[ROOT_LAYOUT_ENTRY];
  if (!chunks) {
    throw new Error(`Next root layout entry is missing: ${manifestPath}`);
  }
  return [...new Set(chunks)].flatMap((chunk) => {
    const chunkPath = resolveBuildFile(buildRoot, chunk);
    if (!existsSync(chunkPath)) {
      throw new Error(`Next client chunk does not exist: ${chunkPath}`);
    }
    const source = readFileSync(chunkPath, 'utf8');
    return rootLayoutForbiddenMarkers.flatMap((marker) => (
      marker.patterns.some((pattern) => source.includes(pattern))
        ? [{ dependency: marker.dependency, chunk }]
        : []
    ));
  }).sort((left, right) => (
    left.dependency.localeCompare(right.dependency, 'en')
    || left.chunk.localeCompare(right.chunk, 'en')
  ));
}

function readRouteRuntimeMeasurement(
  buildRoot: string,
  expectation: (typeof routeRuntimeExpectations)[number],
  graph: ImportGraph,
): WikiRouteRuntimeMeasurement {
  const manifestPath = path.join(
    buildRoot,
    'server',
    'app',
    `${expectation.manifestRoute}_client-reference-manifest.js`,
  );
  const manifest = parseClientReferenceManifest(manifestPath);
  const chunks = [...new Set(Object.values(manifest.entryJSFiles).flat())].sort();
  for (const chunk of chunks) {
    const chunkPath = resolveBuildFile(buildRoot, chunk);
    if (!existsSync(chunkPath)) {
      throw new Error(`Next client chunk does not exist: ${chunkPath}`);
    }
  }
  const includesReactMarkdown = clientEntriesReachReactMarkdown(
    graph,
    Object.keys(manifest.clientModules),
  );

  return Object.freeze({
    pathname: expectation.pathname,
    initialChunkCount: chunks.length,
    includesReactMarkdown,
  });
}

// Production minification may remove react-markdown's diagnostic strings. Use
// the build's client entry identities and the existing source import graph;
// exclude lazy and type-only edges from this initial-runtime boundary.
function clientEntriesReachReactMarkdown(
  graph: ImportGraph,
  clientModules: readonly string[],
): boolean {
  const pending = clientModules.flatMap((clientModule) => {
    const identity = clientModule.replace(/ <module evaluation>$/u, '');
    if (identity.startsWith('[project]/node_modules/')) return [];
    if (!identity.startsWith('[project]/')) {
      throw new Error(`Unsupported Next client module identity: ${identity}`);
    }
    return [path.resolve(graph.projectRoot, identity.slice('[project]/'.length))];
  });
  const visited = new Set<string>();
  let reachesReactMarkdown = false;
  while (pending.length > 0) {
    const resolvedFile = pending.pop();
    if (resolvedFile === undefined) continue;
    // TypeScript resolves generated ESM imports to their adjacent declarations.
    // Follow the corresponding runtime module, never silently discard the edge.
    const file = resolvedFile.replace(/\.d\.([cm]?)ts$/u, '.$1js');
    if (visited.has(file)) continue;
    visited.add(file);
    const node = graph.nodes.get(file);
    if (!node) throw new Error(`Missing Wiki client source in import graph: ${file}`);
    for (const edge of node.imports) {
      if (edge.typeOnly || edge.dynamic) continue;
      if (edge.specifier === 'react-markdown') reachesReactMarkdown = true;
      if (edge.to !== null) pending.push(edge.to);
    }
  }
  return reachesReactMarkdown;
}

function readPreferencesUiClientReferenceViolations(
  buildRoot: string,
): readonly string[] {
  return preferencesUiClientReferenceExpectations.flatMap((expectation) => {
    const manifestPath = path.join(
      buildRoot,
      'server',
      'app',
      `${expectation.manifestRoute}_client-reference-manifest.js`,
    );
    const manifest = parseClientReferenceManifest(manifestPath);
    const clientModules = new Set(
      Object.keys(manifest.clientModules).map((clientModule) => (
        clientModule.replace(/ <module evaluation>$/u, '')
      )),
    );

    return [
      ...expectation.required
        .filter((clientModule) => !clientModules.has(clientModule))
        .map((clientModule) => (
          `${expectation.pathname} must reference ${clientModule}`
        )),
      ...expectation.forbidden
        .filter((clientModule) => clientModules.has(clientModule))
        .map((clientModule) => (
          `${expectation.pathname} must not reference ${clientModule}`
        )),
    ];
  });
}

function parseClientReferenceManifest(pathname: string) {
  if (!existsSync(pathname)) {
    throw new Error(`Next client reference manifest does not exist: ${pathname}`);
  }
  const source = readFileSync(pathname, 'utf8');
  const assignment = source.lastIndexOf(' = ');
  if (assignment < 0) {
    throw new Error(`Next client reference manifest has no payload: ${pathname}`);
  }
  const payload = source.slice(assignment + 3).replace(/;\s*$/u, '');
  let document: unknown;
  try {
    document = JSON.parse(payload);
  } catch (error) {
    throw new Error(`Next client reference manifest is invalid: ${pathname}`, {
      cause: error,
    });
  }
  return clientReferenceManifestSchema.parse(document);
}

function resolveProjectLocalBuildRoot(appRoot: string, distDir: string): string {
  const resolvedAppRoot = path.resolve(appRoot);
  const buildRoot = path.resolve(resolvedAppRoot, distDir);
  const relative = path.relative(resolvedAppRoot, buildRoot);
  if (
    !relative
    || relative === '..'
    || relative.startsWith(`..${path.sep}`)
    || path.isAbsolute(relative)
  ) {
    throw new Error('The Wiki Next distDir must stay inside the app root.');
  }
  return buildRoot;
}

function resolveBuildFile(buildRoot: string, relativePath: string): string {
  const pathname = path.resolve(buildRoot, relativePath);
  const relative = path.relative(buildRoot, pathname);
  if (
    !relative
    || relative === '..'
    || relative.startsWith(`..${path.sep}`)
    || path.isAbsolute(relative)
  ) {
    throw new Error(`Next build file escapes the build root: ${relativePath}`);
  }
  return pathname;
}

function newestSourceFile(
  appRoot: string,
  sourceRoots: readonly string[],
  graphSourceFiles: Iterable<string>,
): Readonly<{ pathname: string; mtimeMs: number }> | null {
  let newest: Readonly<{ pathname: string; mtimeMs: number }> | null = null;
  const consider = (pathname: string): void => {
    const mtimeMs = statSync(pathname).mtimeMs;
    if (newest === null || mtimeMs > newest.mtimeMs) {
      newest = { pathname, mtimeMs };
    }
  };
  for (const pathname of graphSourceFiles) consider(pathname);
  for (const root of sourceRoots) {
    const rootPath = path.join(appRoot, root);
    if (!existsSync(rootPath)) continue;
    const rootMetadata = lstatSync(rootPath);
    if (!rootMetadata.isDirectory()) {
      consider(rootPath);
      continue;
    }
    const visit = (directory: string): void => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.name === '.well-known') continue;
        const pathname = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          visit(pathname);
        } else if (entry.isFile()) {
          consider(pathname);
        }
      }
    };
    visit(rootPath);
  }
  return newest;
}

export function assertNextBuildFresh(
  appRoot: string,
  sourceRoots: readonly string[],
  distDir = '.next',
  assumeFresh = false,
): void {
  const markerPath = resolveProjectLocalBuildRoot(
    appRoot,
    path.join(distDir, 'server', 'app', '[locale]', 'page_client-reference-manifest.js'),
  );
  if (!existsSync(markerPath)) {
    throw new Error(
      'Wiki Next build output is missing '
      + `(${path.relative(appRoot, markerPath)}); `
      + 'run pnpm --filter @daoyuan/wiki build:vercel before verifying.',
    );
  }
  if (assumeFresh) return;
  const buildTime = statSync(markerPath).mtimeMs;
  // The report reads shared packages as well as Wiki source. Use that graph's
  // exact file inventory so dependency installs and task caches do not make
  // a fresh build stale, while shared runtime and export changes do.
  const newest = newestSourceFile(
    appRoot,
    sourceRoots,
    buildWikiClientImportGraph(appRoot).nodes.keys(),
  );
  if (newest !== null && newest.mtimeMs > buildTime) {
    throw new Error(
      `Wiki Next build output is stale: ${path.relative(appRoot, newest.pathname)} `
      + `was modified after ${path.relative(appRoot, markerPath)} was built; `
      + 'run pnpm --filter @daoyuan/wiki build:vercel (add --force when the '
      + 'turbo cache restored an up-to-date build) before verifying.',
    );
  }
}
