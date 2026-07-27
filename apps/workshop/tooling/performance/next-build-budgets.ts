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
  entryJSFiles: z.record(z.string(), z.array(z.string())),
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

export type WorkshopNextBuildBudgets = Readonly<{
  rootLayout: ByteBudget;
  publicRoute: ByteBudget;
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
    rawBytes: 700_000,
    gzipBytes: 185_000,
  },
  publicRoute: {
    rawBytes: 1_900_000,
    gzipBytes: 550_000,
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
  entry: string;
  manifest: string;
  chunks: readonly string[];
  rawBytes: number;
  gzipBytes: number;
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
  functionTraceHighWater: FunctionTraceMeasurement;
  functionTraces: readonly FunctionTraceMeasurement[];
  tracesOverTwentyMebibytes: number;
}>;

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

function routeEntryFromManifest(buildRoot: string, manifest: string): string {
  const relative = path.relative(path.join(buildRoot, 'server', 'app'), manifest)
    .split(path.sep)
    .join('/');
  return `[project]/apps/workshop/src/app/${
    relative.replace(/_client-reference-manifest\.js$/u, '')
  }`;
}

function measureClientEntry(
  buildRoot: string,
  manifest: string,
  entry: string,
): ClientChunkMeasurement {
  const document = parseClientReferenceManifest(manifest);
  const chunks = document.entryJSFiles[entry];
  if (!chunks) {
    throw new Error(`Next client reference manifest is missing ${entry}: ${manifest}`);
  }
  const uniqueChunks = [...new Set(chunks)].sort((left, right) => (
    left.localeCompare(right, 'en')
  ));
  let rawBytes = 0;
  let gzipBytes = 0;
  for (const chunk of uniqueChunks) {
    if (!chunk.startsWith('static/chunks/') || !chunk.endsWith('.js')) {
      throw new Error(`Unexpected initial client chunk path "${chunk}" in ${manifest}`);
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
    entry,
    manifest: path.relative(buildRoot, manifest).split(path.sep).join('/'),
    chunks: uniqueChunks,
    rawBytes,
    gzipBytes,
  };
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
      )
    ))
    .sort(compareClientMeasurements);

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
  );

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
  const enforceClientBudget = (
    label: string,
    measurement: ClientChunkMeasurement,
    budget: ByteBudget,
  ): void => {
    if (measurement.rawBytes > budget.rawBytes) {
      violations.push(
        `${label} raw ${formatBytes(measurement.rawBytes)} > ${
          formatBytes(budget.rawBytes)
        } (${measurement.entry})`,
      );
    }
    if (measurement.gzipBytes > budget.gzipBytes) {
      violations.push(
        `${label} gzip ${formatBytes(measurement.gzipBytes)} > ${
          formatBytes(budget.gzipBytes)
        } (${measurement.entry})`,
      );
    }
  };
  enforceClientBudget('root layout', report.rootLayout, budgets.rootLayout);
  enforceClientBudget(
    'public route high-water',
    report.publicRouteHighWater,
    budgets.publicRoute,
  );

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
    `Workshop root initial JS: ${report.rootLayout.chunks.length} chunks, ${
      formatBytes(report.rootLayout.rawBytes)
    } raw, ${formatBytes(report.rootLayout.gzipBytes)} gzip`,
    `Workshop public initial JS high-water: ${
      report.publicRouteHighWater.chunks.length
    } chunks, ${formatBytes(report.publicRouteHighWater.rawBytes)} raw, ${
      formatBytes(report.publicRouteHighWater.gzipBytes)
    } gzip (${report.publicRouteHighWater.entry})`,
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
