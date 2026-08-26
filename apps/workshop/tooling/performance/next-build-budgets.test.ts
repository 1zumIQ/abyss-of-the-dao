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
  collectWorkshopNextBuildViolations,
  readWorkshopNextBuildReport,
  verifyWorkshopNextBuild,
  WorkshopNextBuildViolationError,
} from './next-build-budgets';

const temporaryRoots: string[] = [];

function temporaryAppRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'workshop-next-build-'));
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

function writeBuildManifest(
  appRoot: string,
  polyfillFiles: readonly string[],
  rootMainFiles: readonly string[],
): void {
  const pathname = path.join(appRoot, '.next', 'build-manifest.json');
  mkdirSync(path.dirname(pathname), { recursive: true });
  writeFileSync(pathname, JSON.stringify({
    polyfillFiles,
    rootMainFiles,
  }));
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

const SHARP_MODULE =
  '../../../node_modules/.pnpm/sharp@1/node_modules/sharp/index.js';
const WORKFLOW_MODULE =
  '../../../node_modules/.pnpm/workflow@1/node_modules/workflow/index.js';
const PLAIN_MODULE = '../../../chunks/plain.js';

function writeMinimalBuild(appRoot: string): void {
  const frameworkChunk = 'static/chunks/framework.js';
  const sharedChunk = 'static/chunks/shared.js';
  const publicChunk = 'static/chunks/public.js';
  const configurationChunk = 'static/chunks/configuration.js';
  const authoringChunk = 'static/chunks/authoring.js';
  const editorChunk = 'static/chunks/editor.js';
  writeChunk(appRoot, frameworkChunk, 'framework client runtime');
  writeChunk(appRoot, sharedChunk, 'shared client runtime');
  writeChunk(appRoot, publicChunk, 'public route client runtime');
  writeChunk(appRoot, configurationChunk, 'configuration client runtime');
  writeChunk(appRoot, authoringChunk, 'authoring client runtime');
  writeChunk(appRoot, editorChunk, 'editor client runtime');
  writeBuildManifest(appRoot, [], [frameworkChunk]);

  const rootLayoutEntry =
    '[project]/apps/workshop/src/app/workshop/layout';
  const writePageManifest = (
    route: string,
    routeChunks: readonly string[],
  ): void => {
    const routeEntry = `[project]/apps/workshop/src/app/${route}`;
    writeClientManifest(appRoot, route, {
      [rootLayoutEntry]: [sharedChunk],
      [routeEntry]: [sharedChunk, ...routeChunks],
    });
  };

  writePageManifest('workshop/(consumer)/page', [publicChunk]);
  writePageManifest('workshop/(consumer)/configurations/page', [
    publicChunk,
    configurationChunk,
  ]);
  for (const route of [
    'workshop/(private)/create/dlc/page',
    'workshop/(private)/create/page',
    'workshop/(private)/dashboard/page',
  ]) {
    writePageManifest(route, [authoringChunk]);
  }
  for (const route of [
    'workshop/(private)/drafts/[draftId]/assets/page',
    'workshop/(private)/drafts/[draftId]/basic/page',
    'workshop/(private)/drafts/[draftId]/entries/page',
    'workshop/(private)/drafts/[draftId]/readme/page',
    'workshop/(private)/drafts/[draftId]/relations/page',
    'workshop/(private)/drafts/[draftId]/release/page',
  ]) {
    writePageManifest(route, [editorChunk]);
  }
  writeClientManifest(appRoot, 'workshop/(consumer)/resource/route', {
    [rootLayoutEntry]: [sharedChunk],
  });

  writeTrace(appRoot, 'workshop/(consumer)/page', {
    [PLAIN_MODULE]: 'public server runtime',
  });
  writeTrace(appRoot, 'workshop/api/healthz/route', {
    [PLAIN_MODULE]: 'health server runtime',
  });
  writeTrace(appRoot, '.well-known/workflow/v1/flow/route', {
    [WORKFLOW_MODULE]: 'workflow flow',
  });
  writeTrace(appRoot, '.well-known/workflow/v1/step/route', {
    [SHARP_MODULE]: 'sharp',
    [WORKFLOW_MODULE]: 'workflow step',
  });
  writeTrace(appRoot, '.well-known/workflow/v1/webhook/[token]/route', {
    [WORKFLOW_MODULE]: 'workflow webhook',
  });
  writeTrace(
    appRoot,
    'workshop/api/assets/upload-intents/[uploadIntentId]/normalize/route',
    { [SHARP_MODULE]: 'sharp' },
  );
  writeTrace(appRoot, 'workshop/api/drafts/[draftId]/submissions/route', {
    [WORKFLOW_MODULE]: 'workflow submissions',
  });
  writeTrace(appRoot, 'workshop/api/drafts/[draftId]/validation-runs/route', {
    [WORKFLOW_MODULE]: 'workflow validation',
  });
  writeTrace(appRoot, 'workshop/api/internal/maintenance/assets/route', {
    [PLAIN_MODULE]: 'maintenance assets',
  });
  writeTrace(appRoot, 'workshop/api/internal/maintenance/consumer-cache/route', {
    [PLAIN_MODULE]: 'maintenance consumer cache',
  });
  writeTrace(appRoot, 'workshop/api/internal/maintenance/publication-cleanup/route', {
    [PLAIN_MODULE]: 'maintenance cleanup',
  });
  writeTrace(appRoot, 'workshop/api/internal/maintenance/registry/route', {
    [PLAIN_MODULE]: 'maintenance registry',
  });
  writeTrace(appRoot, 'workshop/api/readyz/registry/route', {
    [PLAIN_MODULE]: 'readiness',
  });
  writeTrace(
    appRoot,
    'workshop/api/review/publications/[releasePublicationId]/attempts/route',
    { [WORKFLOW_MODULE]: 'workflow attempts' },
  );
  writeTrace(
    appRoot,
    'workshop/api/review/publications/[releasePublicationId]/route',
    { [PLAIN_MODULE]: 'review publications' },
  );
  writeTrace(
    appRoot,
    'workshop/api/review/submissions/[submissionId]/decisions/route',
    { [WORKFLOW_MODULE]: 'workflow decisions' },
  );
  writeTrace(
    appRoot,
    'workshop/api/review/validations/[validationRunId]/attempts/route',
    { [WORKFLOW_MODULE]: 'workflow validation attempts' },
  );
  writeTrace(
    appRoot,
    'workshop/api/review/submissions/[submissionId]/route',
    { [PLAIN_MODULE]: 'review submissions' },
  );
  writeTrace(appRoot, 'workshop/api/validation-runs/[runId]/route', {
    [PLAIN_MODULE]: 'validation run',
  });
}

describe('Workshop Next build structural invariants', () => {
  it('reports real initial chunks and function traces deterministically', () => {
    const appRoot = temporaryAppRoot();
    writeMinimalBuild(appRoot);

    const report = verifyWorkshopNextBuild(appRoot);

    expect(report.rootLayout).toMatchObject({
      chunks: [
        'static/chunks/framework.js',
        'static/chunks/shared.js',
      ],
    });
    expect(report.publicRoutes.map(({ route }) => route)).toEqual([
      'workshop/(consumer)/configurations/page',
      'workshop/(consumer)/page',
    ]);
    expect(report.functionTraces).toHaveLength(19);
    expect(report.functionTraces.find(({ route }) => (
      route === 'workshop/(consumer)/page'
    ))).toMatchObject({
      category: 'public',
      includesSharp: false,
      includesWorkflow: false,
    });
    expect(report.functionTraces.find(({ route }) => (
      route === 'workshop/api/healthz/route'
    ))).toMatchObject({ category: 'lightweight' });
    expect(report.functionTraces.find(({ route }) => (
      route
      === 'workshop/api/assets/upload-intents/[uploadIntentId]/normalize/route'
    ))).toMatchObject({ category: 'asset', includesSharp: true });
  });

  it('fails public and readiness traces that pull in Sharp or Workflow', () => {
    const appRoot = temporaryAppRoot();
    writeMinimalBuild(appRoot);
    writeTrace(appRoot, 'workshop/api/readyz/registry/route', {
      [SHARP_MODULE]: 'sharp',
      [WORKFLOW_MODULE]: 'workflow',
    });

    const violations = collectWorkshopNextBuildViolations(
      readWorkshopNextBuildReport(appRoot),
    );

    expect(violations).toEqual(expect.arrayContaining([
      'public function workshop/api/readyz/registry/route traces Sharp',
      'public function workshop/api/readyz/registry/route traces Workflow',
    ]));
    expect(() => verifyWorkshopNextBuild(appRoot)).toThrow(
      WorkshopNextBuildViolationError,
    );
  });

  it('requires every declared function route to exist', () => {
    const appRoot = temporaryAppRoot();
    writeMinimalBuild(appRoot);
    rmSync(
      path.join(
        appRoot,
        '.next',
        'server',
        'app',
        '.well-known/workflow/v1/flow/route.js.nft.json',
      ),
    );

    const violations = collectWorkshopNextBuildViolations(
      readWorkshopNextBuildReport(appRoot),
    );

    expect(violations).toEqual(expect.arrayContaining([
      'required orchestration function .well-known/workflow/v1/flow/route is missing',
    ]));
  });

  it('enforces exact Sharp and Workflow owner routes', () => {
    const appRoot = temporaryAppRoot();
    writeMinimalBuild(appRoot);

    expect(verifyWorkshopNextBuild(appRoot).functionTraces).toHaveLength(19);

    writeTrace(appRoot, 'workshop/api/assets/upload-intents/route', {
      [SHARP_MODULE]: 'sharp',
    });
    writeTrace(
      appRoot,
      'workshop/api/review/submissions/[submissionId]/route',
      { [WORKFLOW_MODULE]: 'workflow' },
    );
    const violations = collectWorkshopNextBuildViolations(
      readWorkshopNextBuildReport(appRoot),
    );

    expect(violations).toEqual(expect.arrayContaining([
      'asset function workshop/api/assets/upload-intents/route traces Sharp',
      'orchestration function workshop/api/review/submissions/[submissionId]/route traces Workflow',
    ]));
  });

  it('fails when a declared heavy-dependency owner stops tracing it', () => {
    const appRoot = temporaryAppRoot();
    writeMinimalBuild(appRoot);
    rmSync(
      path.join(
        appRoot,
        '.next',
        'server',
        'app',
        '.well-known/workflow/v1/step/route.js.nft.json',
      ),
    );

    const violations = collectWorkshopNextBuildViolations(
      readWorkshopNextBuildReport(appRoot),
    );

    expect(violations).toEqual(expect.arrayContaining([
      'expected Sharp owner .well-known/workflow/v1/step/route does not trace Sharp',
      'expected Workflow owner .well-known/workflow/v1/step/route does not trace Workflow',
    ]));
  });

  it('rejects deferred graph and artifact dependencies in configurations chunks', () => {
    const appRoot = temporaryAppRoot();
    writeMinimalBuild(appRoot);
    writeChunk(
      appRoot,
      'static/chunks/configuration.js',
      [
        '/@xyflow/react/',
        '/elkjs@0.12.0/lib/elk.bundled.js',
        '@zip.js/zip.js',
        '/postcss/lib/parse.js',
        'workshop-dymod/transport-verifier',
      ].join('\n'),
    );

    const report = readWorkshopNextBuildReport(appRoot);

    expect(report.configurationForbiddenDependencies).toEqual([
      {
        dependency: 'ELK',
        chunk: 'static/chunks/configuration.js',
      },
      {
        dependency: 'PostCSS',
        chunk: 'static/chunks/configuration.js',
      },
      {
        dependency: 'transport verifier',
        chunk: 'static/chunks/configuration.js',
      },
      {
        dependency: 'XYFlow',
        chunk: 'static/chunks/configuration.js',
      },
      {
        dependency: 'zip.js',
        chunk: 'static/chunks/configuration.js',
      },
    ]);
    expect(collectWorkshopNextBuildViolations(report))
      .toEqual(expect.arrayContaining([
        'configurations initial JS contains ELK (static/chunks/configuration.js)',
        'configurations initial JS contains PostCSS (static/chunks/configuration.js)',
        'configurations initial JS contains XYFlow (static/chunks/configuration.js)',
        'configurations initial JS contains transport verifier (static/chunks/configuration.js)',
        'configurations initial JS contains zip.js (static/chunks/configuration.js)',
      ]));
  });

  it('rejects editor and Markdown runtimes in the public directory', () => {
    const appRoot = temporaryAppRoot();
    writeMinimalBuild(appRoot);
    writeChunk(
      appRoot,
      'static/chunks/public.js',
      [
        'github.com/remarkjs/react-markdown',
        '/@xyflow/react/',
        '/@codemirror/view/',
        '/elkjs@0.12.0/lib/elk.bundled.js',
      ].join('\n'),
    );

    const report = readWorkshopNextBuildReport(appRoot);

    expect(report.directoryForbiddenDependencies.map(({ dependency }) => dependency))
      .toEqual(['CodeMirror', 'ELK', 'react-markdown', 'XYFlow']);
    expect(collectWorkshopNextBuildViolations(report))
      .toEqual(expect.arrayContaining([
        'directory initial JS contains CodeMirror (static/chunks/public.js)',
        'directory initial JS contains ELK (static/chunks/public.js)',
        'directory initial JS contains react-markdown (static/chunks/public.js)',
        'directory initial JS contains XYFlow (static/chunks/public.js)',
      ]));
  });

  it('fails when the Next build output is stale or missing', () => {
    const freshRoot = temporaryAppRoot();
    writeMinimalBuild(freshRoot);
    expect(() => assertNextBuildFresh(
      freshRoot,
      ['src', 'tooling', 'next.config.mjs'],
      '.next/build-manifest.json',
    )).not.toThrow();

    const staleRoot = temporaryAppRoot();
    writeMinimalBuild(staleRoot);
    const sourcePath = path.join(staleRoot, 'src', 'app', 'page.ts');
    mkdirSync(path.dirname(sourcePath), { recursive: true });
    writeFileSync(sourcePath, 'export default function Page() {}');
    const future = new Date(Date.now() + 60_000);
    utimesSync(sourcePath, future, future);
    expect(() => assertNextBuildFresh(
      staleRoot,
      ['src'],
      '.next/build-manifest.json',
    )).toThrow(/stale/);
    expect(() => assertNextBuildFresh(
      staleRoot,
      ['src'],
      '.next/build-manifest.json',
    )).toThrow(/build:vercel/);
    expect(() => assertNextBuildFresh(
      staleRoot,
      ['src'],
      '.next/build-manifest.json',
      true,
    )).not.toThrow();

    const missingRoot = temporaryAppRoot();
    expect(() => assertNextBuildFresh(
      missingRoot,
      ['src'],
      '.next/build-manifest.json',
    )).toThrow(/is missing/);
    expect(() => assertNextBuildFresh(
      missingRoot,
      ['src'],
      '.next/build-manifest.json',
      true,
    )).toThrow(/is missing/);
  });
});
