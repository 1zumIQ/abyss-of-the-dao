import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { z } from 'zod';

const clientReferenceManifestSchema = z.object({
  entryCSSFiles: z.record(
    z.string(),
    z.array(z.object({
      path: z.string(),
      inlined: z.boolean(),
    }).passthrough()),
  ),
  entryJSFiles: z.record(z.string(), z.array(z.string())),
}).passthrough();

const buildManifestSchema = z.object({
  polyfillFiles: z.array(z.string()),
  rootMainFiles: z.array(z.string()),
}).passthrough();

const functionTraceSchema = z.object({
  version: z.literal(1),
  files: z.array(z.string()),
}).passthrough();

const MEBIBYTE = 1024 * 1024;

export type ByteBudget = Readonly<{
  rawBytes: number;
  gzipBytes: number;
}>;

export type ClientAssetBudget = Readonly<{
  js: ByteBudget;
  css: ByteBudget;
}>;

export type WorkshopNextBuildBudgets = Readonly<{
  rootLayout: ClientAssetBudget;
  publicRoute: ClientAssetBudget;
  privateAuthoringLightRoute: ClientAssetBudget;
  privateAuthoringEditorRoute: ClientAssetBudget;
  functionTraceCategories: Readonly<
    Record<WorkshopFunctionTraceCategory, FunctionTraceCategoryBudget>
  >;
  functionTraceHighWaterBytes: number;
  requiredFunctionRoutes: Readonly<
    Record<string, WorkshopFunctionTraceCategory>
  >;
  sharpTraceOwnerRoutes: readonly string[];
  workflowTraceOwnerRoutes: readonly string[];
}>;

export type WorkshopFunctionTraceCategory =
  | 'lightweight'
  | 'public'
  | 'asset'
  | 'orchestration'
  | 'maintenance'
  | 'application';

export type FunctionTraceCategoryBudget = Readonly<{
  maximumBytes: number;
  maximumTracesOverTwentyMebibytes: number;
}>;

export const WORKSHOP_FUNCTION_TRACE_CATEGORIES = Object.freeze([
  'lightweight',
  'public',
  'asset',
  'orchestration',
  'maintenance',
  'application',
] as const satisfies readonly WorkshopFunctionTraceCategory[]);

/**
 * These limits intentionally leave operating margin while still failing a
 * regression back to the pre-remediation Workshop graph. Update them only
 * from a fresh production build and include the measurement in the change.
 */
export const WORKSHOP_NEXT_BUILD_BUDGETS: WorkshopNextBuildBudgets = {
  rootLayout: {
    js: {
      rawBytes: 1_300_000,
      gzipBytes: 370_000,
    },
    css: {
      rawBytes: 120_000,
      gzipBytes: 23_000,
    },
  },
  publicRoute: {
    js: {
      rawBytes: 2_300_000,
      gzipBytes: 660_000,
    },
    css: {
      rawBytes: 200_000,
      gzipBytes: 35_000,
    },
  },
  privateAuthoringLightRoute: {
    js: {
      rawBytes: 1_950_000,
      gzipBytes: 550_000,
    },
    css: {
      rawBytes: 150_000,
      gzipBytes: 28_000,
    },
  },
  privateAuthoringEditorRoute: {
    js: {
      rawBytes: 2_450_000,
      gzipBytes: 710_000,
    },
    css: {
      rawBytes: 160_000,
      gzipBytes: 31_000,
    },
  },
  functionTraceCategories: {
    lightweight: {
      maximumBytes: 2.5 * MEBIBYTE,
      maximumTracesOverTwentyMebibytes: 0,
    },
    public: {
      maximumBytes: 10 * MEBIBYTE,
      maximumTracesOverTwentyMebibytes: 0,
    },
    asset: {
      maximumBytes: 27 * MEBIBYTE,
      maximumTracesOverTwentyMebibytes: 1,
    },
    orchestration: {
      maximumBytes: 29 * MEBIBYTE,
      maximumTracesOverTwentyMebibytes: 1,
    },
    maintenance: {
      maximumBytes: 9 * MEBIBYTE,
      maximumTracesOverTwentyMebibytes: 0,
    },
    application: {
      maximumBytes: 14 * MEBIBYTE,
      maximumTracesOverTwentyMebibytes: 0,
    },
  },
  functionTraceHighWaterBytes: 29 * MEBIBYTE,
  requiredFunctionRoutes: {
    '.well-known/workflow/v1/flow/route': 'orchestration',
    '.well-known/workflow/v1/step/route': 'orchestration',
    '.well-known/workflow/v1/webhook/[token]/route': 'orchestration',
    'workshop/(consumer)/page': 'public',
    'workshop/api/assets/upload-intents/[uploadIntentId]/normalize/route': 'asset',
    'workshop/api/drafts/[draftId]/submissions/route': 'orchestration',
    'workshop/api/drafts/[draftId]/validation-runs/route': 'orchestration',
    'workshop/api/healthz/route': 'lightweight',
    'workshop/api/internal/maintenance/assets/route': 'asset',
    'workshop/api/internal/maintenance/publication-cleanup/route': 'maintenance',
    'workshop/api/internal/maintenance/registry/route': 'maintenance',
    'workshop/api/readyz/registry/route': 'public',
    'workshop/api/review/publications/[releasePublicationId]/attempts/route':
      'orchestration',
    'workshop/api/review/publications/[releasePublicationId]/route':
      'orchestration',
    'workshop/api/review/submissions/[submissionId]/decisions/route':
      'orchestration',
    'workshop/api/review/submissions/[submissionId]/route': 'orchestration',
    'workshop/api/validation-runs/[runId]/route': 'orchestration',
  },
  sharpTraceOwnerRoutes: [
    '.well-known/workflow/v1/step/route',
    'workshop/api/assets/upload-intents/[uploadIntentId]/normalize/route',
  ],
  workflowTraceOwnerRoutes: [
    '.well-known/workflow/v1/flow/route',
    '.well-known/workflow/v1/step/route',
    '.well-known/workflow/v1/webhook/[token]/route',
    'workshop/api/drafts/[draftId]/submissions/route',
    'workshop/api/drafts/[draftId]/validation-runs/route',
    'workshop/api/internal/maintenance/publication-cleanup/route',
    'workshop/api/review/publications/[releasePublicationId]/attempts/route',
    'workshop/api/review/submissions/[submissionId]/decisions/route',
  ],
};

export type ClientChunkMeasurement = Readonly<{
  route: string;
  entry: string;
  manifest: string;
  chunks: readonly string[];
  rawBytes: number;
  gzipBytes: number;
  cssChunks: readonly string[];
  cssRawBytes: number;
  cssGzipBytes: number;
}>;

export type ClientChunkMarkerViolation = Readonly<{
  dependency:
    | 'CodeMirror'
    | 'Dagre'
    | 'PostCSS'
    | 'react-markdown'
    | 'transport verifier'
    | 'XYFlow'
    | 'zip.js';
  chunk: string;
}>;

export type FunctionTraceMeasurement = Readonly<{
  route: string;
  trace: string;
  fileCount: number;
  bytes: number;
  includesSharp: boolean;
  includesWorkflow: boolean;
  category: WorkshopFunctionTraceCategory;
}>;

export type WorkshopNextBuildReport = Readonly<{
  rootLayout: ClientChunkMeasurement;
  publicRouteHighWater: ClientChunkMeasurement;
  publicRoutes: readonly ClientChunkMeasurement[];
  privateAuthoringLightRouteHighWater: ClientChunkMeasurement;
  privateAuthoringLightRoutes: readonly ClientChunkMeasurement[];
  privateAuthoringEditorRouteHighWater: ClientChunkMeasurement;
  privateAuthoringEditorRoutes: readonly ClientChunkMeasurement[];
  configurationsRoute: ClientChunkMeasurement;
  configurationForbiddenDependencies:
    readonly ClientChunkMarkerViolation[];
  directoryRoute: ClientChunkMeasurement;
  directoryForbiddenDependencies: readonly ClientChunkMarkerViolation[];
  functionTraceHighWater: FunctionTraceMeasurement;
  functionTraces: readonly FunctionTraceMeasurement[];
  tracesOverTwentyMebibytes: number;
}>;

const PRIVATE_AUTHORING_LIGHT_ROUTES = Object.freeze([
  'workshop/(private)/create/dlc/page',
  'workshop/(private)/create/page',
  'workshop/(private)/dashboard/page',
] as const);

const PRIVATE_AUTHORING_EDITOR_ROUTES = Object.freeze([
  'workshop/(private)/drafts/[draftId]/assets/page',
  'workshop/(private)/drafts/[draftId]/basic/page',
  'workshop/(private)/drafts/[draftId]/entries/page',
  'workshop/(private)/drafts/[draftId]/readme/page',
  'workshop/(private)/drafts/[draftId]/relations/page',
  'workshop/(private)/drafts/[draftId]/release/page',
] as const);

const CONFIGURATIONS_ROUTE =
  'workshop/(consumer)/configurations/page';
const DIRECTORY_ROUTE = 'workshop/(consumer)/page';

const CONFIGURATION_FORBIDDEN_MARKERS = Object.freeze([
  {
    dependency: 'zip.js',
    patterns: ['@zip.js/zip.js', '@zip.js+zip.js', '/zip.js/lib/'],
  },
  {
    dependency: 'PostCSS',
    patterns: ['/postcss/lib/', '/postcss@', 'postcss-value-parser'],
  },
  {
    dependency: 'transport verifier',
    patterns: ['workshop-dymod/transport-verifier'],
  },
] as const satisfies readonly Readonly<{
  dependency: ClientChunkMarkerViolation['dependency'];
  patterns: readonly string[];
}>[]);

const DIRECTORY_FORBIDDEN_MARKERS = Object.freeze([
  {
    dependency: 'react-markdown',
    patterns: ['github.com/remarkjs/react-markdown', '/react-markdown@'],
  },
  {
    dependency: 'XYFlow',
    patterns: ['/@xyflow/', '@xyflow+react'],
  },
  {
    dependency: 'CodeMirror',
    patterns: ['/@codemirror/', '@codemirror+'],
  },
  {
    dependency: 'Dagre',
    patterns: ['/@dagrejs/', '@dagrejs+'],
  },
] as const satisfies readonly Readonly<{
  dependency: ClientChunkMarkerViolation['dependency'];
  patterns: readonly string[];
}>[]);

export class WorkshopNextBuildBudgetError extends Error {
  readonly violations: readonly string[];

  constructor(violations: readonly string[]) {
    super([
      'Workshop Next production build exceeded its budgets:',
      ...violations.map((violation) => `- ${violation}`),
    ].join('\n'));
    this.name = 'WorkshopNextBuildBudgetError';
    this.violations = violations;
  }
}

function listFiles(root: string, predicate: (pathname: string) => boolean): string[] {
  if (!existsSync(root)) return [];
  const result: string[] = [];
  const visit = (directory: string): void => {
    const entries = readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name, 'en'));
    for (const entry of entries) {
      const pathname = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(pathname);
      } else if (entry.isFile() && predicate(pathname)) {
        result.push(pathname);
      }
    }
  };
  visit(root);
  return result;
}

function parseClientReferenceManifest(pathname: string) {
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

function parseBuildManifest(pathname: string) {
  let document: unknown;
  try {
    document = JSON.parse(readFileSync(pathname, 'utf8'));
  } catch (error) {
    throw new Error(`Next build manifest is invalid: ${pathname}`, {
      cause: error,
    });
  }
  return buildManifestSchema.parse(document);
}

function routeFromManifest(buildRoot: string, manifest: string): string {
  return path.relative(path.join(buildRoot, 'server', 'app'), manifest)
    .split(path.sep)
    .join('/')
    .replace(/_client-reference-manifest\.js$/u, '');
}

function routeEntryFromManifest(buildRoot: string, manifest: string): string {
  return `[project]/apps/workshop/src/app/${
    routeFromManifest(buildRoot, manifest)
  }`;
}

function measureClientFiles(
  buildRoot: string,
  chunks: readonly string[],
  extension: '.css' | '.js',
  manifest: string,
): Readonly<{
  chunks: readonly string[];
  rawBytes: number;
  gzipBytes: number;
}> {
  const uniqueChunks = [...new Set(chunks)].sort((left, right) => (
    left.localeCompare(right, 'en')
  ));
  let rawBytes = 0;
  let gzipBytes = 0;
  for (const chunk of uniqueChunks) {
    if (
      !chunk.startsWith('static/chunks/')
      || !chunk.endsWith(extension)
    ) {
      throw new Error(
        `Unexpected initial client ${extension.slice(1)} path "${
          chunk
        }" in ${manifest}`,
      );
    }
    const pathname = path.join(buildRoot, chunk);
    if (!existsSync(pathname)) {
      throw new Error(`Initial client chunk is missing: ${pathname}`);
    }
    const bytes = readFileSync(pathname);
    rawBytes += bytes.byteLength;
    gzipBytes += gzipSync(bytes, { level: 9 }).byteLength;
  }
  return {
    chunks: uniqueChunks,
    rawBytes,
    gzipBytes,
  };
}

function measureClientEntry(
  buildRoot: string,
  manifest: string,
  entry: string,
  frameworkChunks: readonly string[],
): ClientChunkMeasurement {
  const document = parseClientReferenceManifest(manifest);
  const entryChunks = document.entryJSFiles[entry];
  const entryCss = document.entryCSSFiles[entry];
  if (!entryChunks || !entryCss) {
    throw new Error(`Next client reference manifest is missing ${entry}: ${manifest}`);
  }
  const js = measureClientFiles(
    buildRoot,
    [...frameworkChunks, ...entryChunks],
    '.js',
    manifest,
  );
  const css = measureClientFiles(
    buildRoot,
    entryCss.map(({ path: cssPath }) => cssPath),
    '.css',
    manifest,
  );
  return {
    route: routeFromManifest(buildRoot, manifest),
    entry,
    manifest: path.relative(buildRoot, manifest).split(path.sep).join('/'),
    chunks: js.chunks,
    rawBytes: js.rawBytes,
    gzipBytes: js.gzipBytes,
    cssChunks: css.chunks,
    cssRawBytes: css.rawBytes,
    cssGzipBytes: css.gzipBytes,
  };
}

function findForbiddenDependencies(
  buildRoot: string,
  measurement: ClientChunkMeasurement,
  markers: readonly Readonly<{
    dependency: ClientChunkMarkerViolation['dependency'];
    patterns: readonly string[];
  }>[],
): ClientChunkMarkerViolation[] {
  const violations: ClientChunkMarkerViolation[] = [];
  for (const chunk of measurement.chunks) {
    const source = readFileSync(path.join(buildRoot, chunk), 'utf8');
    for (const marker of markers) {
      if (marker.patterns.some((pattern) => source.includes(pattern))) {
        violations.push({
          dependency: marker.dependency,
          chunk,
        });
      }
    }
  }
  return violations.sort((left, right) => (
    left.dependency.localeCompare(right.dependency, 'en')
    || left.chunk.localeCompare(right.chunk, 'en')
  ));
}

function normalizeTraceRoute(buildRoot: string, trace: string): string {
  return path.relative(path.join(buildRoot, 'server', 'app'), trace)
    .split(path.sep)
    .join('/')
    .replace(/\.js\.nft\.json$/u, '');
}

function isLightweightFunction(route: string): boolean {
  return route === 'workshop/api/healthz/route'
    || route === 'workshop-static/[...path]/route';
}

function classifyFunction(
  route: string,
): FunctionTraceMeasurement['category'] {
  if (isLightweightFunction(route)) return 'lightweight';
  if (
    route.startsWith('workshop/(consumer)/')
    || route.startsWith('workshop/api/registry/')
    || route.startsWith('workshop/api/readyz/')
  ) return 'public';
  if (
    route.startsWith('workshop/api/assets/')
    || route.startsWith('workshop/api/internal/blob/')
    || route.startsWith('workshop/api/internal/maintenance/assets/')
  ) return 'asset';
  if (
    route.startsWith('.well-known/workflow/')
    || route.startsWith('workshop/api/review/')
    || route.startsWith('workshop/api/validation-runs/')
    || (
      route.startsWith('workshop/api/drafts/')
      && (
        route.includes('/submissions/')
        || route.includes('/validation-runs/')
      )
    )
  ) return 'orchestration';
  if (route.startsWith('workshop/api/internal/maintenance/')) {
    return 'maintenance';
  }
  return 'application';
}

function traceIncludesSharp(pathname: string): boolean {
  const normalized = pathname.split(path.sep).join('/');
  return normalized.includes('/node_modules/.pnpm/sharp@')
    || normalized.includes('/node_modules/sharp/')
    || normalized.includes('/node_modules/.pnpm/@img+sharp-')
    || normalized.includes('/node_modules/@img/sharp-');
}

function traceIncludesWorkflow(pathname: string): boolean {
  const normalized = pathname.split(path.sep).join('/');
  return normalized.includes('/node_modules/.pnpm/workflow@')
    || normalized.includes('/node_modules/workflow/')
    || normalized.includes('/node_modules/.pnpm/@workflow+')
    || normalized.includes('/node_modules/@workflow/');
}

function measureFunctionTrace(
  buildRoot: string,
  trace: string,
): FunctionTraceMeasurement {
  let document: unknown;
  try {
    document = JSON.parse(readFileSync(trace, 'utf8'));
  } catch (error) {
    throw new Error(`Next function trace is invalid: ${trace}`, { cause: error });
  }
  const parsed = functionTraceSchema.parse(document);
  const tracedFiles = [...new Set(parsed.files.map((file) => (
    path.resolve(path.dirname(trace), file)
  )))].sort((left, right) => left.localeCompare(right, 'en'));
  let bytes = 0;
  for (const pathname of tracedFiles) {
    if (!existsSync(pathname)) {
      throw new Error(`Next function trace target is missing: ${pathname}`);
    }
    const metadata = lstatSync(pathname);
    if (!metadata.isFile() && !metadata.isSymbolicLink()) {
      throw new Error(`Next function trace target is not a file: ${pathname}`);
    }
    bytes += statSync(pathname).size;
  }
  const route = normalizeTraceRoute(buildRoot, trace);
  return {
    route,
    trace: path.relative(buildRoot, trace).split(path.sep).join('/'),
    fileCount: tracedFiles.length,
    bytes,
    includesSharp: tracedFiles.some(traceIncludesSharp),
    includesWorkflow: tracedFiles.some(traceIncludesWorkflow),
    category: classifyFunction(route),
  };
}

function compareClientMeasurements(
  left: ClientChunkMeasurement,
  right: ClientChunkMeasurement,
): number {
  return right.rawBytes - left.rawBytes
    || right.gzipBytes - left.gzipBytes
    || left.entry.localeCompare(right.entry, 'en');
}

function compareFunctionMeasurements(
  left: FunctionTraceMeasurement,
  right: FunctionTraceMeasurement,
): number {
  return right.bytes - left.bytes
    || left.route.localeCompare(right.route, 'en');
}

function formatBytes(bytes: number): string {
  return `${bytes} B (${(bytes / MEBIBYTE).toFixed(2)} MiB)`;
}

export function readWorkshopNextBuildReport(
  appRoot: string,
): WorkshopNextBuildReport {
  const buildRoot = path.join(appRoot, '.next');
  const appBuildRoot = path.join(buildRoot, 'server', 'app');
  const buildManifestPath = path.join(buildRoot, 'build-manifest.json');
  if (!existsSync(buildManifestPath)) {
    throw new Error(`Next build manifest is missing: ${buildManifestPath}`);
  }
  const buildManifest = parseBuildManifest(buildManifestPath);
  const frameworkChunks = [
    ...buildManifest.polyfillFiles,
    ...buildManifest.rootMainFiles,
  ];
  const manifests = listFiles(
    appBuildRoot,
    (pathname) => pathname.endsWith('_client-reference-manifest.js'),
  );
  if (manifests.length === 0) {
    throw new Error(`No Next client reference manifests found under ${appBuildRoot}`);
  }

  const publicManifests = manifests.filter((manifest) => (
    manifest.split(path.sep).join('/').includes('/workshop/(consumer)/')
    && path.basename(manifest) === 'page_client-reference-manifest.js'
  ));
  if (publicManifests.length === 0) {
    throw new Error('The Next build contains no Workshop public route manifests.');
  }
  const publicRoutes = publicManifests
    .map((manifest) => (
      measureClientEntry(
        buildRoot,
        manifest,
        routeEntryFromManifest(buildRoot, manifest),
        frameworkChunks,
      )
    ))
    .sort(compareClientMeasurements);

  const manifestsByRoute = new Map(manifests.map((manifest) => [
    routeFromManifest(buildRoot, manifest),
    manifest,
  ]));
  const measureRequiredRoutes = (
    routes: readonly string[],
    label: string,
  ): ClientChunkMeasurement[] => routes.map((route) => {
    const manifest = manifestsByRoute.get(route);
    if (!manifest) {
      throw new Error(`The Next build is missing ${label} route manifest: ${route}`);
    }
    return measureClientEntry(
      buildRoot,
      manifest,
      routeEntryFromManifest(buildRoot, manifest),
      frameworkChunks,
    );
  }).sort(compareClientMeasurements);

  const privateAuthoringLightRoutes = measureRequiredRoutes(
    PRIVATE_AUTHORING_LIGHT_ROUTES,
    'private authoring',
  );
  const privateAuthoringEditorRoutes = measureRequiredRoutes(
    PRIVATE_AUTHORING_EDITOR_ROUTES,
    'private editor',
  );

  const rootLayoutEntry = '[project]/apps/workshop/src/app/workshop/layout';
  const rootLayoutManifest = publicManifests.find((manifest) => {
    const document = parseClientReferenceManifest(manifest);
    return rootLayoutEntry in document.entryJSFiles;
  });
  if (!rootLayoutManifest) {
    throw new Error('The Next build contains no Workshop root layout client entry.');
  }
  const rootLayout = measureClientEntry(
    buildRoot,
    rootLayoutManifest,
    rootLayoutEntry,
    frameworkChunks,
  );
  const configurationsRoute = publicRoutes.find(({ route }) => (
    route === CONFIGURATIONS_ROUTE
  ));
  if (!configurationsRoute) {
    throw new Error(
      `The Next build is missing configurations route manifest: ${
        CONFIGURATIONS_ROUTE
      }`,
    );
  }
  const directoryRoute = publicRoutes.find(({ route }) => (
    route === DIRECTORY_ROUTE
  ));
  if (!directoryRoute) {
    throw new Error(
      `The Next build is missing directory route manifest: ${DIRECTORY_ROUTE}`,
    );
  }

  const traces = listFiles(
    appBuildRoot,
    (pathname) => pathname.endsWith('.js.nft.json'),
  ).map((trace) => measureFunctionTrace(buildRoot, trace))
    .sort(compareFunctionMeasurements);
  if (traces.length === 0) {
    throw new Error(`No Next function traces found under ${appBuildRoot}`);
  }

  return {
    rootLayout,
    publicRouteHighWater: publicRoutes[0],
    publicRoutes,
    privateAuthoringLightRouteHighWater: privateAuthoringLightRoutes[0],
    privateAuthoringLightRoutes,
    privateAuthoringEditorRouteHighWater: privateAuthoringEditorRoutes[0],
    privateAuthoringEditorRoutes,
    configurationsRoute,
    configurationForbiddenDependencies:
      findForbiddenDependencies(
        buildRoot,
        configurationsRoute,
        CONFIGURATION_FORBIDDEN_MARKERS,
      ),
    directoryRoute,
    directoryForbiddenDependencies: findForbiddenDependencies(
      buildRoot,
      directoryRoute,
      DIRECTORY_FORBIDDEN_MARKERS,
    ),
    functionTraceHighWater: traces[0],
    functionTraces: traces,
    tracesOverTwentyMebibytes: traces.filter(({ bytes }) => (
      bytes > 20 * MEBIBYTE
    )).length,
  };
}

export function collectWorkshopNextBuildBudgetViolations(
  report: WorkshopNextBuildReport,
  budgets: WorkshopNextBuildBudgets = WORKSHOP_NEXT_BUILD_BUDGETS,
): string[] {
  const violations: string[] = [];
  const enforceByteBudget = (
    label: string,
    measurement: ByteBudget,
    budget: ByteBudget,
    source: string,
  ): void => {
    if (measurement.rawBytes > budget.rawBytes) {
      violations.push(
        `${label} raw ${formatBytes(measurement.rawBytes)} > ${
          formatBytes(budget.rawBytes)
        } (${source})`,
      );
    }
    if (measurement.gzipBytes > budget.gzipBytes) {
      violations.push(
        `${label} gzip ${formatBytes(measurement.gzipBytes)} > ${
          formatBytes(budget.gzipBytes)
        } (${source})`,
      );
    }
  };
  const enforceClientBudget = (
    label: string,
    measurement: ClientChunkMeasurement,
    budget: ClientAssetBudget,
  ): void => {
    enforceByteBudget(`${label} JS`, measurement, budget.js, measurement.route);
    enforceByteBudget(`${label} CSS`, {
      rawBytes: measurement.cssRawBytes,
      gzipBytes: measurement.cssGzipBytes,
    }, budget.css, measurement.route);
  };
  enforceClientBudget('root layout', report.rootLayout, budgets.rootLayout);
  enforceClientBudget(
    'public route high-water',
    report.publicRouteHighWater,
    budgets.publicRoute,
  );
  enforceClientBudget(
    'private authoring light route high-water',
    report.privateAuthoringLightRouteHighWater,
    budgets.privateAuthoringLightRoute,
  );
  enforceClientBudget(
    'private authoring editor route high-water',
    report.privateAuthoringEditorRouteHighWater,
    budgets.privateAuthoringEditorRoute,
  );
  for (const violation of report.configurationForbiddenDependencies) {
    violations.push(
      `configurations initial JS contains ${violation.dependency} (${
        violation.chunk
      })`,
    );
  }
  for (const violation of report.directoryForbiddenDependencies) {
    violations.push(
      `directory initial JS contains ${violation.dependency} (${
        violation.chunk
      })`,
    );
  }

  if (report.functionTraceHighWater.bytes > budgets.functionTraceHighWaterBytes) {
    violations.push(
      `function trace high-water ${
        formatBytes(report.functionTraceHighWater.bytes)
      } > ${formatBytes(budgets.functionTraceHighWaterBytes)} (${
        report.functionTraceHighWater.route
      })`,
    );
  }

  const tracesByRoute = new Map(report.functionTraces.map((trace) => [
    trace.route,
    trace,
  ]));
  for (const [route, expectedCategory] of Object.entries(
    budgets.requiredFunctionRoutes,
  )) {
    const trace = tracesByRoute.get(route);
    if (!trace) {
      violations.push(`required ${expectedCategory} function ${route} is missing`);
    } else if (trace.category !== expectedCategory) {
      violations.push(
        `required function ${route} category ${trace.category} != ${
          expectedCategory
        }`,
      );
    }
  }
  const sharpTraceOwnerRoutes = new Set(budgets.sharpTraceOwnerRoutes);
  const workflowTraceOwnerRoutes = new Set(budgets.workflowTraceOwnerRoutes);
  const tracedSharpRoutes = new Set<string>();
  const tracedWorkflowRoutes = new Set<string>();
  for (const trace of report.functionTraces) {
    const budget = budgets.functionTraceCategories[trace.category];
    if (trace.bytes > budget.maximumBytes) {
      violations.push(
        `${trace.category} function ${trace.route} trace ${
          formatBytes(trace.bytes)
        } > ${formatBytes(budget.maximumBytes)}`,
      );
    }
    if (trace.includesSharp && !sharpTraceOwnerRoutes.has(trace.route)) {
      violations.push(`${trace.category} function ${trace.route} traces Sharp`);
    }
    if (trace.includesSharp) tracedSharpRoutes.add(trace.route);
    if (
      trace.includesWorkflow
      && !workflowTraceOwnerRoutes.has(trace.route)
    ) {
      violations.push(`${trace.category} function ${trace.route} traces Workflow`);
    }
    if (trace.includesWorkflow) tracedWorkflowRoutes.add(trace.route);
  }
  for (const route of sharpTraceOwnerRoutes) {
    if (!tracedSharpRoutes.has(route)) {
      violations.push(`expected Sharp owner ${route} does not trace Sharp`);
    }
  }
  for (const route of workflowTraceOwnerRoutes) {
    if (!tracedWorkflowRoutes.has(route)) {
      violations.push(`expected Workflow owner ${route} does not trace Workflow`);
    }
  }
  for (const category of WORKSHOP_FUNCTION_TRACE_CATEGORIES) {
    const budget = budgets.functionTraceCategories[category];
    const overTwenty = report.functionTraces.filter((trace) => (
      trace.category === category && trace.bytes > 20 * MEBIBYTE
    )).length;
    if (overTwenty > budget.maximumTracesOverTwentyMebibytes) {
      violations.push(
        `${category} functions over 20 MiB ${overTwenty} > ${
          budget.maximumTracesOverTwentyMebibytes
        }`,
      );
    }
  }
  return violations;
}

export function verifyWorkshopNextBuild(
  appRoot: string,
  budgets: WorkshopNextBuildBudgets = WORKSHOP_NEXT_BUILD_BUDGETS,
): WorkshopNextBuildReport {
  const report = readWorkshopNextBuildReport(appRoot);
  const violations = collectWorkshopNextBuildBudgetViolations(report, budgets);
  if (violations.length > 0) throw new WorkshopNextBuildBudgetError(violations);
  return report;
}

export function formatWorkshopNextBuildReport(
  report: WorkshopNextBuildReport,
): string {
  const formatClientMeasurement = (
    label: string,
    measurement: ClientChunkMeasurement,
  ): string => (
    `${label}: JS ${measurement.chunks.length} chunks, ${
      formatBytes(measurement.rawBytes)
    } raw, ${formatBytes(measurement.gzipBytes)} gzip; CSS ${
      measurement.cssChunks.length
    } chunks, ${formatBytes(measurement.cssRawBytes)} raw, ${
      formatBytes(measurement.cssGzipBytes)
    } gzip (${measurement.route})`
  );
  const sharpRoutes = report.functionTraces
    .filter(({ includesSharp }) => includesSharp)
    .map(({ route }) => route)
    .sort((left, right) => left.localeCompare(right, 'en'));
  const workflowRoutes = report.functionTraces
    .filter(({ includesWorkflow }) => includesWorkflow)
    .map(({ route }) => route)
    .sort((left, right) => left.localeCompare(right, 'en'));
  const categories = WORKSHOP_FUNCTION_TRACE_CATEGORIES.map((category) => {
    const traces = report.functionTraces.filter((trace) => (
      trace.category === category
    ));
    const highWater = [...traces].sort(compareFunctionMeasurements)[0];
    return `Workshop ${category} traces: ${traces.length}; high-water=${
      highWater === undefined
        ? 'n/a'
        : `${formatBytes(highWater.bytes)} (${highWater.route})`
    }; >20MiB=${traces.filter(({ bytes }) => bytes > 20 * MEBIBYTE).length}; `
      + `Sharp=${traces.filter(({ includesSharp }) => includesSharp).length}; `
      + `Workflow=${
        traces.filter(({ includesWorkflow }) => includesWorkflow).length
      }`;
  });
  return [
    formatClientMeasurement(
      'Workshop root initial assets',
      report.rootLayout,
    ),
    formatClientMeasurement(
      'Workshop public initial assets high-water',
      report.publicRouteHighWater,
    ),
    formatClientMeasurement(
      'Workshop private authoring light assets high-water',
      report.privateAuthoringLightRouteHighWater,
    ),
    formatClientMeasurement(
      'Workshop private authoring editor assets high-water',
      report.privateAuthoringEditorRouteHighWater,
    ),
    `Workshop configurations forbidden initial dependencies: ${
      report.configurationForbiddenDependencies.length === 0
        ? 'none'
        : report.configurationForbiddenDependencies.map((violation) => (
          `${violation.dependency} (${violation.chunk})`
        )).join(', ')
    }`,
    `Workshop directory forbidden initial dependencies: ${
      report.directoryForbiddenDependencies.length === 0
        ? 'none'
        : report.directoryForbiddenDependencies.map((violation) => (
          `${violation.dependency} (${violation.chunk})`
        )).join(', ')
    }`,
    `Workshop function trace high-water: ${
      formatBytes(report.functionTraceHighWater.bytes)
    } (${report.functionTraceHighWater.route})`,
    `Workshop traces over 20 MiB: ${report.tracesOverTwentyMebibytes}/${
      report.functionTraces.length
    }`,
    `Workshop Sharp trace owners: ${
      sharpRoutes.length === 0 ? 'none' : sharpRoutes.join(', ')
    }`,
    `Workshop Workflow trace owners: ${
      workflowRoutes.length === 0 ? 'none' : workflowRoutes.join(', ')
    }`,
    ...categories,
  ].join('\n');
}
