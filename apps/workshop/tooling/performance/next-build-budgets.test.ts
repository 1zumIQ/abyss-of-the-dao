import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { afterEach, describe, expect, it } from 'vitest';

import {
  collectWorkshopNextBuildBudgetViolations,
  readWorkshopNextBuildReport,
  verifyWorkshopNextBuild,
  WorkshopNextBuildBudgetError,
  type WorkshopNextBuildBudgets,
} from './next-build-budgets';

const temporaryRoots: string[] = [];

function temporaryAppRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'workshop-next-budget-'));
  temporaryRoots.push(root);
  return root;
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

function writeClientManifest(
  appRoot: string,
  route: string,
  entries: Record<string, readonly string[]>,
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
        JSON.stringify({ entryJSFiles: entries })
      };`,
  );
}

function writeChunk(appRoot: string, chunk: string, source: string): void {
  const pathname = path.join(appRoot, '.next', chunk);
  mkdirSync(path.dirname(pathname), { recursive: true });
  writeFileSync(pathname, source);
}

function writeTrace(
  appRoot: string,
  route: string,
  files: Readonly<Record<string, string>>,
): void {
  const pathname = path.join(
    appRoot,
    '.next',
    'server',
    'app',
    `${route}.js.nft.json`,
  );
  mkdirSync(path.dirname(pathname), { recursive: true });
  const relativeFiles: string[] = [];
  for (const [relative, source] of Object.entries(files)) {
    const target = path.resolve(path.dirname(pathname), relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, source);
    relativeFiles.push(relative);
  }
  writeFileSync(pathname, JSON.stringify({ version: 1, files: relativeFiles }));
}

const roomyBudgets: WorkshopNextBuildBudgets = {
  rootLayout: { rawBytes: 10_000, gzipBytes: 10_000 },
  publicRoute: { rawBytes: 10_000, gzipBytes: 10_000 },
  functionTraceCategories: {
    lightweight: {
      maximumBytes: 10_000,
      maximumTracesOverTwentyMebibytes: 0,
    },
    public: {
      maximumBytes: 10_000,
      maximumTracesOverTwentyMebibytes: 0,
    },
    asset: {
      maximumBytes: 10_000,
      maximumTracesOverTwentyMebibytes: 0,
    },
    orchestration: {
      maximumBytes: 10_000,
      maximumTracesOverTwentyMebibytes: 0,
    },
    maintenance: {
      maximumBytes: 10_000,
      maximumTracesOverTwentyMebibytes: 0,
    },
    application: {
      maximumBytes: 10_000,
      maximumTracesOverTwentyMebibytes: 0,
    },
  },
  functionTraceHighWaterBytes: 10_000,
  requiredFunctionRoutes: {
    'workshop/(consumer)/page': 'public',
    'workshop/api/healthz/route': 'lightweight',
  },
  sharpTraceOwnerRoutes: [],
  workflowTraceOwnerRoutes: [],
};

function writeMinimalBuild(appRoot: string): void {
  const sharedChunk = 'static/chunks/shared.js';
  const publicChunk = 'static/chunks/public.js';
  writeChunk(appRoot, sharedChunk, 'shared client runtime');
  writeChunk(appRoot, publicChunk, 'public route client runtime');
  writeClientManifest(appRoot, 'workshop/(consumer)/page', {
    '[project]/apps/workshop/src/app/workshop/layout': [sharedChunk],
    '[project]/apps/workshop/src/app/workshop/(consumer)/page': [
      sharedChunk,
      publicChunk,
    ],
  });
  writeClientManifest(appRoot, 'workshop/(consumer)/resource/route', {
    '[project]/apps/workshop/src/app/workshop/layout': [sharedChunk],
  });
  writeTrace(appRoot, 'workshop/(consumer)/page', {
    '../../../../chunks/public.js': 'public server runtime',
  });
  writeTrace(appRoot, 'workshop/api/healthz/route', {
    '../../../../chunks/health.js': 'health server runtime',
  });
}

describe('Workshop Next build budgets', () => {
  it('measures real initial chunks and function traces deterministically', () => {
    const appRoot = temporaryAppRoot();
    writeMinimalBuild(appRoot);

    const report = verifyWorkshopNextBuild(appRoot, roomyBudgets);

    expect(report.rootLayout).toMatchObject({
      chunks: ['static/chunks/shared.js'],
      rawBytes: Buffer.byteLength('shared client runtime'),
      gzipBytes: gzipSync('shared client runtime', { level: 9 }).byteLength,
    });
    expect(report.publicRouteHighWater.rawBytes).toBe(
      Buffer.byteLength('shared client runtime')
      + Buffer.byteLength('public route client runtime'),
    );
    expect(report.functionTraceHighWater).toMatchObject({
      route: 'workshop/(consumer)/page',
      category: 'public',
      includesSharp: false,
      includesWorkflow: false,
    });
  });

  it('fails public and readiness traces that pull in Sharp or Workflow', () => {
    const appRoot = temporaryAppRoot();
    writeMinimalBuild(appRoot);
    writeTrace(appRoot, 'workshop/api/readyz/registry/route', {
      '../../../../../../../node_modules/.pnpm/sharp@1/node_modules/sharp/index.js':
        'sharp',
      '../../../../../../../node_modules/.pnpm/@workflow+utils@1/node_modules/@workflow/utils/index.js':
        'workflow',
    });

    const report = readWorkshopNextBuildReport(appRoot);
    const violations = collectWorkshopNextBuildBudgetViolations(
      report,
      roomyBudgets,
    );

    expect(violations).toEqual(expect.arrayContaining([
      'public function workshop/api/readyz/registry/route traces Sharp',
      'public function workshop/api/readyz/registry/route traces Workflow',
    ]));
    expect(() => verifyWorkshopNextBuild(appRoot, roomyBudgets)).toThrow(
      WorkshopNextBuildBudgetError,
    );
  });

  it('requires enabled-build function traces and their exact categories', () => {
    const appRoot = temporaryAppRoot();
    writeMinimalBuild(appRoot);

    const report = readWorkshopNextBuildReport(appRoot);
    const violations = collectWorkshopNextBuildBudgetViolations(report, {
      ...roomyBudgets,
      requiredFunctionRoutes: {
        ...roomyBudgets.requiredFunctionRoutes,
        '.well-known/workflow/v1/flow/route': 'orchestration',
        'workshop/api/healthz/route': 'application',
      },
    });

    expect(violations).toEqual(expect.arrayContaining([
      'required orchestration function .well-known/workflow/v1/flow/route is missing',
      'required function workshop/api/healthz/route category lightweight != application',
    ]));
  });

  it('enforces exact Sharp and Workflow owner routes', () => {
    const appRoot = temporaryAppRoot();
    writeMinimalBuild(appRoot);
    const normalizeRoute =
      'workshop/api/assets/upload-intents/[uploadIntentId]/normalize/route';
    const decisionRoute =
      'workshop/api/review/submissions/[submissionId]/decisions/route';
    writeTrace(appRoot, normalizeRoute, {
      '../../../../../../../../node_modules/.pnpm/sharp@1/node_modules/sharp/index.js':
        'sharp',
    });
    writeTrace(appRoot, decisionRoute, {
      '../../../../../../../../node_modules/.pnpm/workflow@1/node_modules/workflow/index.js':
        'workflow',
    });
    const exactOwnerBudgets: WorkshopNextBuildBudgets = {
      ...roomyBudgets,
      requiredFunctionRoutes: {
        ...roomyBudgets.requiredFunctionRoutes,
        [normalizeRoute]: 'asset',
        [decisionRoute]: 'orchestration',
      },
      sharpTraceOwnerRoutes: [normalizeRoute],
      workflowTraceOwnerRoutes: [decisionRoute],
    };

    expect(verifyWorkshopNextBuild(appRoot, exactOwnerBudgets).functionTraces)
      .toHaveLength(4);

    writeTrace(appRoot, 'workshop/api/assets/upload-intents/route', {
      '../../../../../../node_modules/.pnpm/sharp@1/node_modules/sharp/index.js':
        'sharp',
    });
    writeTrace(
      appRoot,
      'workshop/api/review/submissions/[submissionId]/route',
      {
        '../../../../../../../node_modules/.pnpm/workflow@1/node_modules/workflow/index.js':
          'workflow',
      },
    );
    const violations = collectWorkshopNextBuildBudgetViolations(
      readWorkshopNextBuildReport(appRoot),
      exactOwnerBudgets,
    );

    expect(violations).toEqual(expect.arrayContaining([
      'asset function workshop/api/assets/upload-intents/route traces Sharp',
      'orchestration function workshop/api/review/submissions/[submissionId]/route traces Workflow',
    ]));
  });

  it('fails when a declared heavy-dependency owner stops tracing it', () => {
    const appRoot = temporaryAppRoot();
    writeMinimalBuild(appRoot);

    const violations = collectWorkshopNextBuildBudgetViolations(
      readWorkshopNextBuildReport(appRoot),
      {
        ...roomyBudgets,
        sharpTraceOwnerRoutes: ['workshop/(consumer)/page'],
        workflowTraceOwnerRoutes: ['workshop/api/healthz/route'],
      },
    );

    expect(violations).toEqual(expect.arrayContaining([
      'expected Sharp owner workshop/(consumer)/page does not trace Sharp',
      'expected Workflow owner workshop/api/healthz/route does not trace Workflow',
    ]));
  });

  it('fails raw, gzip, public trace, lightweight trace and high-water budgets', () => {
    const appRoot = temporaryAppRoot();
    writeMinimalBuild(appRoot);

    const report = readWorkshopNextBuildReport(appRoot);
    const violations = collectWorkshopNextBuildBudgetViolations(report, {
      ...roomyBudgets,
      rootLayout: { rawBytes: 1, gzipBytes: 1 },
      publicRoute: { rawBytes: 1, gzipBytes: 1 },
      functionTraceCategories: Object.fromEntries(
        Object.entries(roomyBudgets.functionTraceCategories).map((
          [category, budget],
        ) => [category, { ...budget, maximumBytes: 1 }]),
      ) as WorkshopNextBuildBudgets['functionTraceCategories'],
      functionTraceHighWaterBytes: 1,
    });

    expect(violations).toHaveLength(7);
    expect(violations.join('\n')).toContain('root layout raw');
    expect(violations.join('\n')).toContain('root layout gzip');
    expect(violations.join('\n')).toContain('public route high-water raw');
    expect(violations.join('\n')).toContain('public route high-water gzip');
    expect(violations.join('\n')).toContain('function trace high-water');
    expect(violations.join('\n')).toContain(
      'public function workshop/(consumer)/page trace',
    );
    expect(violations.join('\n')).toContain(
      'lightweight function workshop/api/healthz/route trace',
    );
  });
});
