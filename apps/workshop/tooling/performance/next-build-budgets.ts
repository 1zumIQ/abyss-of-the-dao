import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  statSync,
} from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

const clientReferenceManifestSchema = z.object({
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

export type WorkshopFunctionTraceCategory =
  | 'lightweight'
  | 'public'
  | 'asset'
  | 'orchestration'
  | 'maintenance'
  | 'application';

export const WORKSHOP_FUNCTION_TRACE_CATEGORIES = Object.freeze([
  'lightweight',
  'public',
  'asset',
  'orchestration',
  'maintenance',
  'application',
] as const satisfies readonly WorkshopFunctionTraceCategory[]);

/**
 * Structural invariants of the Workshop production build. These are not size
 * measurements: every declared route must exist as a server trace in its
 * exact category, and Sharp/Workflow may only be traced by their owners.
 */
export const WORKSHOP_REQUIRED_FUNCTION_ROUTES: Readonly<
  Record<string, WorkshopFunctionTraceCategory>
> = {
  '.well-known/workflow/v1/flow/route': 'orchestration',
  '.well-known/workflow/v1/step/route': 'orchestration',
  '.well-known/workflow/v1/webhook/[token]/route': 'orchestration',
  'workshop/(consumer)/page': 'public',
  'workshop/api/assets/upload-intents/[uploadIntentId]/normalize/route': 'asset',
  'workshop/api/drafts/[draftId]/submissions/route': 'orchestration',
  'workshop/api/drafts/[draftId]/validation-runs/route': 'orchestration',
  'workshop/api/healthz/route': 'lightweight',
  'workshop/api/internal/maintenance/assets/route': 'asset',
  'workshop/api/internal/maintenance/consumer-cache/route': 'maintenance',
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
  'workshop/api/review/validations/[validationRunId]/attempts/route':
    'orchestration',
  'workshop/api/validation-runs/[runId]/route': 'orchestration',
};

export const WORKSHOP_SHARP_TRACE_OWNER_ROUTES = Object.freeze([
  '.well-known/workflow/v1/step/route',
  'workshop/api/assets/upload-intents/[uploadIntentId]/normalize/route',
] as const);

export const WORKSHOP_WORKFLOW_TRACE_OWNER_ROUTES = Object.freeze([
  '.well-known/workflow/v1/flow/route',
  '.well-known/workflow/v1/step/route',
  '.well-known/workflow/v1/webhook/[token]/route',
  'workshop/api/drafts/[draftId]/submissions/route',
  'workshop/api/drafts/[draftId]/validation-runs/route',
  'workshop/api/review/publications/[releasePublicationId]/attempts/route',
  'workshop/api/review/submissions/[submissionId]/decisions/route',
  'workshop/api/review/validations/[validationRunId]/attempts/route',
] as const);

export type ClientChunkMeasurement = Readonly<{
  route: string;
  entry: string;
  manifest: string;
  chunks: readonly string[];
}>;

export type ClientChunkMarkerViolation = Readonly<{
  dependency:
    | 'CodeMirror'
    | 'ELK'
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
  includesSharp: boolean;
  includesWorkflow: boolean;
  category: WorkshopFunctionTraceCategory;
}>;

export type WorkshopNextBuildReport = Readonly<{
  rootLayout: ClientChunkMeasurement;
  publicRoutes: readonly ClientChunkMeasurement[];
  privateAuthoringLightRoutes: readonly ClientChunkMeasurement[];
  privateAuthoringEditorRoutes: readonly ClientChunkMeasurement[];
  configurationsRoute: ClientChunkMeasurement;
  configurationForbiddenDependencies: readonly ClientChunkMarkerViolation[];
  directoryRoute: ClientChunkMeasurement;
  directoryForbiddenDependencies: readonly ClientChunkMarkerViolation[];
  functionTraces: readonly FunctionTraceMeasurement[];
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
    dependency: 'ELK',
    patterns: ['/elkjs/', 'elkjs@', 'elkjs+'],
  },
  {
    dependency: 'XYFlow',
    patterns: ['/@xyflow/', '@xyflow+react'],
  },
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
    dependency: 'ELK',
    patterns: ['/elkjs/', 'elkjs@', 'elkjs+'],
  },
] as const satisfies readonly Readonly<{
  dependency: ClientChunkMarkerViolation['dependency'];
  patterns: readonly string[];
}>[]);

export class WorkshopNextBuildViolationError extends Error {
  readonly violations: readonly string[];

  constructor(violations: readonly string[]) {
    super([
      'Workshop Next production build violated its structural invariants:',
      ...violations.map((violation) => `- ${violation}`),
    ].join('\n'));
    this.name = 'WorkshopNextBuildViolationError';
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

function measureClientEntry(
  buildRoot: string,
  manifest: string,
  entry: string,
  frameworkChunks: readonly string[],
): ClientChunkMeasurement {
  const document = parseClientReferenceManifest(manifest);
  const entryChunks = document.entryJSFiles[entry];
  if (!entryChunks) {
    throw new Error(`Next client reference manifest is missing ${entry}: ${manifest}`);
  }
  const chunks = [...new Set([...frameworkChunks, ...entryChunks])]
    .sort((left, right) => left.localeCompare(right, 'en'));
  for (const chunk of chunks) {
    if (!chunk.startsWith('static/chunks/') || !chunk.endsWith('.js')) {
      throw new Error(
        `Unexpected initial client JS path "${chunk}" in ${manifest}`,
      );
    }
    const pathname = path.join(buildRoot, chunk);
    if (!existsSync(pathname)) {
      throw new Error(`Initial client chunk is missing: ${pathname}`);
    }
  }
  return {
    route: routeFromManifest(buildRoot, manifest),
    entry,
    manifest: path.relative(buildRoot, manifest).split(path.sep).join('/'),
    chunks,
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
  for (const pathname of tracedFiles) {
    if (!existsSync(pathname)) {
      throw new Error(`Next function trace target is missing: ${pathname}`);
    }
    const metadata = lstatSync(pathname);
    if (!metadata.isFile() && !metadata.isSymbolicLink()) {
      throw new Error(`Next function trace target is not a file: ${pathname}`);
    }
  }
  const route = normalizeTraceRoute(buildRoot, trace);
  return {
    route,
    trace: path.relative(buildRoot, trace).split(path.sep).join('/'),
    fileCount: tracedFiles.length,
    includesSharp: tracedFiles.some(traceIncludesSharp),
    includesWorkflow: tracedFiles.some(traceIncludesWorkflow),
    category: classifyFunction(route),
  };
}

function compareRouteMeasurements(
  left: ClientChunkMeasurement,
  right: ClientChunkMeasurement,
): number {
  return left.route.localeCompare(right.route, 'en');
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
    .sort(compareRouteMeasurements);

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
  }).sort(compareRouteMeasurements);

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
    .sort((left, right) => left.route.localeCompare(right.route, 'en'));
  if (traces.length === 0) {
    throw new Error(`No Next function traces found under ${appBuildRoot}`);
  }

  return {
    rootLayout,
    publicRoutes,
    privateAuthoringLightRoutes,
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
    functionTraces: traces,
  };
}

export function collectWorkshopNextBuildViolations(
  report: WorkshopNextBuildReport,
): string[] {
  const violations: string[] = [];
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

  const tracesByRoute = new Map(report.functionTraces.map((trace) => [
    trace.route,
    trace,
  ]));
  for (const [route, expectedCategory] of Object.entries(
    WORKSHOP_REQUIRED_FUNCTION_ROUTES,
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

  const sharpOwnerRoutes = new Set<string>(WORKSHOP_SHARP_TRACE_OWNER_ROUTES);
  const workflowOwnerRoutes = new Set<string>(WORKSHOP_WORKFLOW_TRACE_OWNER_ROUTES);
  const tracedSharpRoutes = new Set<string>();
  const tracedWorkflowRoutes = new Set<string>();
  for (const trace of report.functionTraces) {
    if (trace.includesSharp && !sharpOwnerRoutes.has(trace.route)) {
      violations.push(`${trace.category} function ${trace.route} traces Sharp`);
    }
    if (trace.includesSharp) tracedSharpRoutes.add(trace.route);
    if (
      trace.includesWorkflow
      && !workflowOwnerRoutes.has(trace.route)
    ) {
      violations.push(`${trace.category} function ${trace.route} traces Workflow`);
    }
    if (trace.includesWorkflow) tracedWorkflowRoutes.add(trace.route);
  }
  for (const route of sharpOwnerRoutes) {
    if (!tracedSharpRoutes.has(route)) {
      violations.push(`expected Sharp owner ${route} does not trace Sharp`);
    }
  }
  for (const route of workflowOwnerRoutes) {
    if (!tracedWorkflowRoutes.has(route)) {
      violations.push(`expected Workflow owner ${route} does not trace Workflow`);
    }
  }
  return violations;
}

export function verifyWorkshopNextBuild(
  appRoot: string,
): WorkshopNextBuildReport {
  const report = readWorkshopNextBuildReport(appRoot);
  const violations = collectWorkshopNextBuildViolations(report);
  if (violations.length > 0) throw new WorkshopNextBuildViolationError(violations);
  return report;
}

export function formatWorkshopNextBuildReport(
  report: WorkshopNextBuildReport,
): string {
  const formatClientMeasurement = (
    label: string,
    measurement: ClientChunkMeasurement,
  ): string => (
    `${label}: ${measurement.chunks.length} initial chunks (${measurement.route})`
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
    return `Workshop ${category} traces: ${traces.length}; Sharp=${
      traces.filter(({ includesSharp }) => includesSharp).length
    }; Workflow=${
      traces.filter(({ includesWorkflow }) => includesWorkflow).length
    }`;
  });
  return [
    formatClientMeasurement(
      'Workshop root initial assets',
      report.rootLayout,
    ),
    `Workshop public routes: ${report.publicRoutes.length}`,
    `Workshop private authoring light routes: ${report.privateAuthoringLightRoutes.length}`,
    `Workshop private authoring editor routes: ${report.privateAuthoringEditorRoutes.length}`,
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
    `Workshop Sharp trace owners: ${
      sharpRoutes.length === 0 ? 'none' : sharpRoutes.join(', ')
    }`,
    `Workshop Workflow trace owners: ${
      workflowRoutes.length === 0 ? 'none' : workflowRoutes.join(', ')
    }`,
    ...categories,
  ].join('\n');
}

function newestSourceFile(
  appRoot: string,
  sourceRoots: readonly string[],
): Readonly<{ pathname: string; mtimeMs: number }> | null {
  let newest: Readonly<{ pathname: string; mtimeMs: number }> | null = null;
  const consider = (pathname: string): void => {
    const mtimeMs = statSync(pathname).mtimeMs;
    if (newest === null || mtimeMs > newest.mtimeMs) {
      newest = { pathname, mtimeMs };
    }
  };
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
  buildMarker: string,
  assumeFresh = false,
): void {
  const markerPath = path.join(appRoot, buildMarker);
  if (!existsSync(markerPath)) {
    throw new Error(
      `Workshop Next build output is missing (${buildMarker}); `
      + 'run pnpm --filter @daoyuan/workshop build:vercel before verifying.',
    );
  }
  if (assumeFresh) return;
  const buildTime = statSync(markerPath).mtimeMs;
  const newest = newestSourceFile(appRoot, sourceRoots);
  if (newest !== null && newest.mtimeMs > buildTime) {
    throw new Error(
      `Workshop Next build output is stale: ${
        path.relative(appRoot, newest.pathname)
      } was modified after ${buildMarker} was built; `
      + 'run pnpm --filter @daoyuan/workshop build:vercel (add --force when '
      + 'the turbo cache restored an up-to-date build) before verifying.',
    );
  }
}
