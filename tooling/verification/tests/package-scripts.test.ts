import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { gateVitestMaxWorkers } from '@daoyuan/config/testing/vitest-budget';

import { skippedInput, type DryRunTask } from '../check-affected.ts';
import { fullWorkloads } from '../ci-plan/full.ts';
import { groupedWorkspaces } from '../test-groups/plan.ts';
import { listRepositoryFiles, pathInventory, pathInventoryCommand, pathInventoryVariable } from '../path-inventory.ts';
import { unclassifiedSpecs, wikiSuites } from '../../../e2e/fixtures/wiki-suites';
import { browserSuiteOwners, browserSuites, browserSuiteTasks, hashedFiles, wikiSuiteTasks } from './support/browser-suites.ts';

type PackageJson = Readonly<{
  devDependencies?: Readonly<Record<string, string>>;
  scripts?: Readonly<Record<string, string>>;
}>;

type TurboConfig = Readonly<{
  globalDependencies?: readonly string[];
  globalEnv?: readonly string[];
  globalPassThroughEnv?: readonly string[];
  tasks?: Readonly<Record<string, Readonly<{
    cache?: boolean;
    dependsOn?: readonly string[];
    env?: readonly string[];
    inputs?: readonly string[];
    outputs?: readonly string[];
    passThroughEnv?: readonly string[];
  }>>>;
}>;

type VercelConfig = Readonly<{
  buildCommand?: string;
  git?: {
    deploymentEnabled?: Readonly<Record<string, boolean>>;
  };
}>;

const root = process.cwd();

function readJson<T>(pathname: string): T {
  return JSON.parse(readFileSync(resolve(root, pathname), 'utf8')) as T;
}

const rootPackage = readJson<PackageJson>('package.json');
const dataPackage = readJson<PackageJson>('packages/data/package.json');
const cardDataPackage = readJson<PackageJson>('packages/card-data/package.json');
const workshopPackage = readJson<PackageJson>('apps/workshop/package.json');
const databasePackage = readJson<PackageJson>('packages/database/package.json');
const previewerPackage = readJson<PackageJson>('packages/previewer/package.json');
const scriptsPackage = readJson<PackageJson>('apps/scripts/package.json');
const e2ePackage = readJson<PackageJson>('e2e/package.json');
const devToolingPackage = readJson<PackageJson>('tooling/dev/package.json');
const verificationPackage = readJson<PackageJson>('tooling/verification/package.json');
const unitTestPackages = [
  'apps/check-ip/package.json',
  'apps/scripts/package.json',
  'apps/wiki/package.json',
  'packages/auth/package.json',
  'packages/card-data/package.json',
  'packages/content/package.json',
  'packages/data/package.json',
  'packages/domain/package.json',
  'packages/cloudflare-waf/package.json',
  'packages/ip-badge/package.json',
  'packages/monitoring/package.json',
  'packages/notifications/package.json',
  'packages/rules/package.json',
  'packages/schema/package.json',
  'packages/search/package.json',
  'tooling/daoyuan-ops-cli/package.json',
  'tooling/verification/package.json',
].map((pathname) => readJson<PackageJson>(pathname));
const turbo = readJson<TurboConfig>('turbo.json');
const appTurbo = {
  data: readJson<TurboConfig>('packages/data/turbo.json'),
  cardData: readJson<TurboConfig>('packages/card-data/turbo.json'),
  wiki: readJson<TurboConfig>('apps/wiki/turbo.json'),
  workshop: readJson<TurboConfig>('apps/workshop/turbo.json'),
  previewer: readJson<TurboConfig>('packages/previewer/turbo.json'),
  scripts: readJson<TurboConfig>('apps/scripts/turbo.json'),
  verification: readJson<TurboConfig>('tooling/verification/turbo.json'),
  e2e: readJson<TurboConfig>('e2e/turbo.json'),
} as const;
const vercelConfigs = [
  readJson<VercelConfig>('apps/scripts/vercel.json'),
];

function scriptValues(pkg: PackageJson): string[] {
  return Object.values(pkg.scripts ?? {});
}

function taskHashes(targets: string[], environment: NodeJS.ProcessEnv): Map<string, string> {
  const { tasks } = JSON.parse(execFileSync(resolve(root, 'node_modules/.bin/turbo'), [
    'run', ...targets, '--cache=local:r', '--dry=json',
  ], {
    cwd: root,
    env: { ...process.env, ...environment },
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })) as { tasks: (DryRunTask & { hash: string })[] };
  return new Map(tasks.filter(task => task.command !== '<NONEXISTENT>').map(task => [task.taskId, task.hash]));
}

const upstreamStylesheet = resolve(root, 'packages/ui/src/styles/tokens.css');

const verificationTestTasks = [
  'test:repo-config', 'test:repo-tasks', 'test:repo-runtime', 'test:repo-probes', 'test:repo-wiki-suites',
  'test:repo-sources', 'test:repo-fixtures', 'test:repo-docs', 'test:repo-references', 'test:repo-imports',
];
// Each unit test group is a task of its own; the test-groups suite checks them.
const groupTasks = [...new Set(groupedWorkspaces.flatMap((workspace) => Object.keys(
  readJson<PackageJson>(`${workspace}/package.json`).scripts ?? {},
).filter((name) => name.startsWith('test:unit:'))))].sort();
const testTasks = ['test:unit', ...groupTasks, 'test:probes', ...verificationTestTasks, 'test:resolver-wasm', 'test:workflow:cloudflare'];
const staticTasks = ['typecheck', 'lint', 'validate:module-boundaries', 'validate:unused'];

/** The files TypeScript checks for the configs a workspace's `typecheck` script names. */
function typecheckedFiles(workspace: string): Set<string> {
  const { typecheck = '' } = readJson<PackageJson>(`${workspace}/package.json`).scripts ?? {};
  return new Set([...typecheck.matchAll(/ -p (\S+\.json)/gu)].flatMap(([, config]) => {
    const pathname = resolve(root, workspace, config!);
    const { config: json, error } = ts.readConfigFile(pathname, ts.sys.readFile);
    if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
    return ts.parseJsonConfigFileContent(json, ts.sys, dirname(pathname), undefined, pathname).fileNames;
  }));
}

/** Runs the affected gate's static and test tasks in every workspace with extra Turbo flags. */
function gate(flags: readonly string[]): string {
  return execFileSync(resolve(root, 'node_modules/.bin/turbo'), ['run', ...staticTasks, ...testTasks, ...flags], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}
let gateGraph: { tasks: DryRunTask[] } | undefined;
/** One hashing dry run of the gate, shared by the tests that read its cache keys. */
function gateTasks(): DryRunTask[] {
  gateGraph ??= JSON.parse(gate(['--dry=json'])) as { tasks: DryRunTask[] };
  return gateGraph.tasks;
}

describe('monorepo operational safety', () => {
  it('keeps build cache inputs independent of tests and registrations', () => {
    // Resolve the real task graph: inherited inputs and explicit upstream globs
    // must agree, including scriptless package nodes in the ^build chain.
    const graph = JSON.parse(execFileSync(resolve(root, 'node_modules/.bin/turbo'), ['run', 'build', 'build:cloudflare:compile', '--dry=json'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })) as { tasks: Array<DryRunTask & {
      resolvedTaskDefinition: { env: string[]; outputs: string[] };
    }> };
    const inputs = new Map(graph.tasks.map((task) => [
      task.taskId,
      new Set(Object.keys(task.inputs).map((file) => resolve(root, task.directory, file))),
    ]));
    // A scriptless node that no executable build depends on, such as the E2E
    // workspace's, keys nothing that is built.
    const feedsBuild = new Set<string>();
    const pending = graph.tasks.filter(({ command }) => command !== '<NONEXISTENT>').map(({ taskId }) => taskId);
    for (let taskId = pending.pop(); taskId; taskId = pending.pop()) {
      if (feedsBuild.has(taskId)) continue;
      feedsBuild.add(taskId);
      pending.push(...graph.tasks.find((task) => task.taskId === taskId)!.dependencies);
    }
    for (const [task, files] of inputs) {
      if (!feedsBuild.has(task)) continue;
      expect([...files].filter((file) => file.endsWith('/module-boundaries.ts')), task).toEqual([]);
      expect([...files].filter((file) => file.endsWith('/frozen-fixtures.ts')), task).toEqual([]);
      expect([...files].filter((file) => file.endsWith('/knip.workspace.ts')), task).toEqual([]);
      expect([...files].filter((file) => file.endsWith('/lint-baseline.json')), task).toEqual([]);
      expect([...files].filter((file) => file.endsWith('/oxlint-overrides.json')), task).toEqual([]);
      expect(files.has(resolve(root, 'packages/schema/src/text.test.ts')), task).toBe(false);
      expect(files.has(resolve(root, 'packages/applause/vitest-setup.ts')), task).toBe(false);
      for (const testSupport of [
        'apps/scripts/e2e/character-creator/playwright.config.ts',
        'apps/workshop/tooling/testing/browser-fixtures/auth/app.tsx',
        'apps/workshop/tooling/testing/e2e/workshop-viewport-fixture.tsx',
        'apps/workshop/tooling/testing/e2e/workshop-tavern-browser-fixture.ts',
        'packages/notifications/e2e/fixtures/center/app.tsx',
        'packages/config/testing/browser-fixture.ts',
        'packages/config/testing/playwright.ts',
      ]) {
        expect(files.has(resolve(root, testSupport)), `${task}: ${testSupport}`).toBe(false);
      }
    }
    expect(inputs.get('@daoyuan/schema#build')).toContain(resolve(root, 'packages/schema/src/text.ts'));
    // Data's build actually executes this freshness suite, so it must remain
    // hashed even though ordinary source-only build nodes exclude unit tests.
    expect(inputs.get('@daoyuan/data#build'))
      .toContain(resolve(root, 'packages/data/src/build/build-data.integration.test.ts'));
    expect(inputs.get('@daoyuan/data#build'))
      .toContain(resolve(root, 'packages/config/testing/vitest-config.ts'));
    expect(inputs.get('@daoyuan/data#build'))
      .toContain(resolve(root, 'packages/data/generated/public/applause-character-registry.json'));

    for (const app of ['wiki', 'workshop']) {
      const compile = graph.tasks.find(task => task.taskId === `@daoyuan/${app}#build:cloudflare:compile`)!;
      const build = graph.tasks.find(task => task.taskId === `@daoyuan/${app}#build`)!;
      expect(compile.command).not.toBe('<NONEXISTENT>');
      expect(compile.resolvedTaskDefinition.env).toEqual(expect.arrayContaining([
        ...build.resolvedTaskDefinition.env, 'CLOUDFLARE_ENV', 'DAOYUAN_ENVIRONMENT', 'WORKERS_BUILD_TOOLCHAIN', 'NODE_OPTIONS',
      ]));
      expect(compile.resolvedTaskDefinition.outputs).toContain('dist/**');
      expect(inputs.get(compile.taskId)).toContain(resolve(root, `apps/${app}/vite.config.ts`));
      // Builds bundle upstream stylesheets: the scriptless ^build nodes hash
      // them, and the Cloudflare compile follows the stylesheets chain.
      for (const task of [build, compile]) {
        expect(hashedFiles(graph.tasks, task.taskId), task.taskId).toContain(upstreamStylesheet);
      }
    }
  });

  it('isolates the two long capability suites without dropping or repeating any target', () => {
    const jobs = fullWorkloads.filter((job) => job.tasks.some((task) => task.endsWith('#test:e2e')));
    // The world map's pictures cross threads differently in WebKit, so its suite needs both browsers.
    const worldMap = '@daoyuan/world-map#test:e2e';
    const targets = [...browserSuiteOwners.map((owner) => `@daoyuan/${owner}#test:e2e`), worldMap];
    expect(jobs.flatMap((job) => job.tasks).sort()).toEqual(targets.sort());
    const long = jobs.find((job) => job.tasks.includes('@daoyuan/editor#test:e2e'))!;
    expect([...long.tasks].sort()).toEqual(['@daoyuan/editor#test:e2e', '@daoyuan/previewer#test:e2e']);
    expect(long.concurrency).toBeGreaterThanOrEqual(long.tasks.length);
    for (const job of jobs) expect(job.browsers).toBe(job.tasks.includes(worldMap) ? 'chromium webkit' : 'chromium');
  });

  it('limits planner, report and profiler edits to the repository suites that read them', () => {
    const tasks = gateTasks();
    const inputs = verificationTestTasks.map((name) => ({
      name, files: hashedFiles(tasks, `@daoyuan/verification#${name}`),
    }));
    const readers = (file: string) => inputs
      .filter(({ files }) => files.has(resolve(root, 'tooling/verification', file)))
      .map(({ name }) => name).sort();
    const scanners = ['test:repo-imports', 'test:repo-references', 'test:repo-sources'];
    expect(readers('test-profile/ci-runs.ts')).toEqual(scanners);
    expect(readers('ci-plan/cli.ts')).toEqual(scanners);
    expect(readers('change-surface/report.ts')).toEqual(scanners);
    expect(readers('change-surface/invalidation.ts')).toEqual(['test:repo-config', ...scanners]);
    for (const file of ['ci-plan/full.ts', 'change-surface/git.ts', 'test-groups/plan.ts']) {
      expect(readers(file), file).toEqual([...scanners, 'test:repo-tasks']);
    }
  });

  it('isolates capability browser inputs from unit tests and unrelated navigation fixtures', () => {
    const owners = browserSuiteOwners;
    const graph = { tasks: browserSuiteTasks() };
    const inputs = new Map(graph.tasks.map((task) => [
      task.taskId,
      new Set(Object.keys(task.inputs).map((file) => resolve(root, task.directory, file))),
    ]));
    // Typecheck and lint do not bundle stylesheets. The Workshop unit suite
    // builds the Creator artifact, so its inputs include the builder and CSS.
    expect(hashedFiles(graph.tasks, '@daoyuan/ui#test:unit')).toContain(upstreamStylesheet);
    for (const task of ['typecheck', 'lint']) {
      const files = hashedFiles(graph.tasks, `@daoyuan/workshop#${task}`);
      expect(files, task).toContain(resolve(root, 'packages/ui/package.json'));
      expect(files, task).not.toContain(upstreamStylesheet);
    }
    const workshopUnit = hashedFiles(graph.tasks, '@daoyuan/workshop#test:unit');
    expect(workshopUnit).toContain(resolve(root, 'apps/scripts/tooling/build/build-character-creator.ts'));
    expect(workshopUnit).toContain(upstreamStylesheet);
    for (const task of [
      '@daoyuan/editor#test:e2e',
      '@daoyuan/editor#test:e2e:navigation',
      '@daoyuan/workshop#test:e2e:composition',
      '@daoyuan/workshop#test:e2e:navigation',
      '@daoyuan/workshop#test:e2e:cloudflare-preview:default',
      '@daoyuan/e2e#test:workshop-runtime',
    ]) {
      expect(hashedFiles(graph.tasks, task), task).toContain(upstreamStylesheet);
    }
    for (const owner of owners) {
      const unit = inputs.get(`@daoyuan/${owner}#test:unit`)!;
      const browser = inputs.get(`@daoyuan/${owner}#test:e2e`)!;
      expect([...unit].filter((file) => file.includes(`/packages/${owner}/e2e/`)), owner).toEqual([]);
      expect([...browser].filter((file) => /\.test\.|\/vitest[^/]*|\/__tests__\//u.test(file)), owner)
        .toEqual([]);
      expect(browser, owner).toContain(resolve(root, 'packages/config/testing/browser-fixture.ts'));
      const retries = resolve(root, 'packages/config/testing/playwright.ts');
      expect(browser, owner).toContain(retries);
      expect(unit, owner).not.toContain(retries);
    }
    const navigation: Record<string, Readonly<{ used: string; unrelated?: string; spec?: string }>> = {
      editor: {
        used: 'packages/editor/e2e/fixtures/entry-layout/read-models.ts',
        unrelated: 'packages/editor/e2e/fixtures/entry-layout/app.tsx',
        spec: 'packages/editor/e2e/readme-layout.spec.ts',
      },
      previewer: {
        used: 'packages/previewer/e2e/fixtures/preview-panel/app.tsx',
        unrelated: 'packages/previewer/e2e/fixtures/toast-clearance/app.tsx',
        spec: 'packages/previewer/e2e/toast-clearance.spec.ts',
      },
      // The lightbox suite is the package's only browser suite.
      'release-presentation': {
        used: 'packages/release-presentation/e2e/fixtures/lightbox/app.tsx',
      },
      workshop: {
        used: 'apps/workshop/tooling/testing/browser-fixtures/preview-panel/read-models.ts',
        unrelated: 'apps/workshop/tooling/testing/browser-fixtures/workshop-layout/app.tsx',
        spec: 'apps/workshop/tooling/testing/browser-tests/composition/workshop-layout-overflow.spec.ts',
      },
    };
    for (const [owner, files] of Object.entries(navigation)) {
      const task = inputs.get(`@daoyuan/${owner}#test:e2e:navigation`)!;
      expect(task, owner).toContain(resolve(root, files.used));
      if (files.unrelated) expect(task, owner).not.toContain(resolve(root, files.unrelated));
      if (files.spec) expect(task, owner).not.toContain(resolve(root, files.spec));
    }
    const previewFixture = resolve(root, 'packages/previewer/testing/preview-panel-fixture.ts');
    for (const task of ['test:e2e:composition', 'test:e2e:navigation']) {
      expect(inputs.get(`@daoyuan/workshop#${task}`), task).toContain(previewFixture);
    }
    for (const task of ['typecheck', 'lint']) {
      expect(inputs.get(`@daoyuan/workshop#${task}`), task).toContain(previewFixture);
    }
    expect(inputs.get('@daoyuan/previewer#test:unit')).not.toContain(previewFixture);
    expect(inputs.get('@daoyuan/previewer#transit')).not.toContain(previewFixture);
    // Scripts still owns a real Vitest test alongside its streaming browser suite.
    expect([...inputs.get('@daoyuan/scripts#test:unit')!]
      .filter((file) => file.includes('/apps/scripts/e2e/'))).toEqual([
      resolve(root, 'apps/scripts/e2e/streaming/static-server.test.ts'),
      resolve(root, 'apps/scripts/e2e/streaming/static-server.ts'),
    ]);
    expect(inputs.get('@daoyuan/e2e#test:workshop-runtime'))
      .toContain(resolve(root, 'apps/workshop/tooling/testing/e2e/workshop-viewport-fixture.tsx'));
    expect(inputs.get('@daoyuan/e2e#test:workshop-runtime'))
      .toContain(resolve(root, 'e2e/fixtures/js-slash-runner-parent.ts'));
    for (const task of ['test:workshop-runtime', 'test:auth-cookie-flow', 'test:auth-dpop-flow']) {
      expect(inputs.get(`@daoyuan/e2e#${task}`), task).toContain(resolve(root, 'e2e/tsconfig.json'));
    }
    for (const task of ['test:unit', 'test:workflow:cloudflare']) {
      const files = inputs.get(`@daoyuan/workshop#${task}`)!;
      expect([...files].filter((file) => /\/tooling\/(?:browser-fixtures|browser-tests|e2e)\//u.test(file)), task)
        .toEqual([]);
    }
  });

  it('invalidates Workshop composition for both fixture trees and their Playwright tests', () => {
    const inputs = hashedFiles(browserSuiteTasks(), '@daoyuan/workshop#test:e2e:composition');
    expect([...inputs]).toEqual(expect.arrayContaining([
      'apps/workshop/tooling/testing/browser-tests/composition/playwright.config.ts',
      'apps/workshop/tooling/testing/browser-tests/composition/preview-panel.spec.ts',
      'apps/workshop/tooling/testing/browser-tests/composition/workshop-layout-overflow.spec.ts',
      'apps/workshop/tooling/testing/browser-fixtures/preview-panel/read-models.ts',
      'apps/workshop/tooling/testing/browser-fixtures/workshop-layout/review-submission.tsx',
      'packages/config/testing/text-contrast.ts',
    ].map((file) => resolve(root, file))));
    expect(inputs).not.toContain(resolve(root, 'apps/workshop/tooling/testing/browser-fixtures/auth/app.tsx'));
  });

  it.each([
    ['e2e#test:auth-dpop-flow', 'e2e/fixtures/host-document.ts'],
    ['e2e#test:auth-dpop-flow', 'e2e/fixtures/weekly-rankings.ts'],
    ['ui#test:e2e', 'apps/workshop/public/daoyuan-logo.png'],
    ['previewer#test:e2e', 'apps/workshop/public/daoyuan-logo.png'],
    ['registry#test:e2e', 'packages/config/testing/fixture-app-router.ts'],
    ['tavern-runtime#test:e2e:transport', 'packages/previewer/src/domain/tavern-apply-rejection.ts'],
    ['tavern-runtime#test:e2e:transport', 'apps/workshop/tooling/testing/e2e/tavern-response-diagnostics.ts'],
    ['tavern-runtime#test:e2e:transport', 'apps/workshop/src/platform/observability/client/bootstrap.ts'],
    ['tavern-runtime#test:e2e:transport', 'packages/workshop-observability/src/failure/browser-reporter.ts'],
    ['world-map#test:e2e', 'packages/world-map/src/ui/render/decoder.ts'],
    ['world-map#test:e2e', 'packages/effect-kit/src/lifetime.ts'],
  ])('invalidates %s when its browser input %s changes', (task, file) => {
    expect(hashedFiles(browserSuiteTasks(), `@daoyuan/${task}`)).toContain(resolve(root, file));
  });

  // A suite reruns when a file it loads changes, and only then. Bundled suites
  // follow each workspace's own `sources`, not its upstream `transit` chain.
  // Wiki cross-zone and Cloudflare preview build the whole Workshop Worker, so
  // they stay on Workshop's transit chain.
  type BrowserSuite = keyof typeof browserSuites;
  const everySuite = Object.keys(browserSuites) as BrowserSuite[];
  it.each<[string, string, readonly BrowserSuite[]]>([
    // #1121 changed only Script Review; composition renders its analysis section.
    ['Script Review server', 'packages/script-review/src/server/report-storage.ts', ['composition', 'crossZone', 'cloudflarePreview']],
    ['Script Review UI', 'packages/script-review/src/ui/AnalysisSection.tsx', ['composition', 'crossZone', 'cloudflarePreview']],
    ['Workshop route', 'apps/workshop/src/app/workshop/[locale]/layout.tsx', ['crossZone', 'cloudflarePreview']],
    ['Workshop route the DPoP fixture serves', 'apps/workshop/src/platform/registry/artifact-consumer.ts', ['dpop', 'crossZone', 'cloudflarePreview']],
    ['Workshop database schema', 'packages/database/src/workshop/schema/index.ts', ['crossZone', 'cloudflarePreview']],
    ['authoring UI', 'packages/editor/src/authoring/ui/api/request.ts', ['crossZone', 'cloudflarePreview']],
    ['Workshop globals stylesheet', 'apps/workshop/src/app/globals.css', ['runtime', 'composition', 'wikiFixtures', 'wikiLayout', 'crossZone', 'cloudflarePreview']],
    ['Workshop document stylesheet', 'apps/workshop/src/app/document.css', ['runtime', 'composition', 'wikiFixtures', 'wikiLayout', 'crossZone', 'cloudflarePreview']],
    ['Workshop site stylesheet', 'apps/workshop/src/app/site.css', ['runtime', 'composition', 'wikiFixtures', 'wikiLayout', 'crossZone', 'cloudflarePreview']],
    ['Workshop entry stylesheet', 'apps/workshop/src/app/entry.css', ['runtime', 'composition', 'wikiFixtures', 'wikiLayout', 'crossZone', 'cloudflarePreview']],
    // The Auth fixtures bundle only the stylesheets their modules import (#1190).
    ['shared stylesheet', 'packages/ui/src/styles/tokens.css', everySuite.filter((suite) => suite !== 'cookie' && suite !== 'dpop')],
    ['UI stylesheet the DPoP fixture bundles', 'packages/ui/src/components/template-markdown.module.css', everySuite.filter((suite) => suite !== 'cookie')],
    ['UI stylesheet no Auth fixture bundles', 'packages/ui/src/components/help-hint.module.css', everySuite.filter((suite) => suite !== 'cookie' && suite !== 'dpop')],
    ['schema module only the Workshop DPoP fixture bundles', 'packages/schema/src/canonical-json.ts', everySuite.filter((suite) => suite !== 'cookie')],
    ['P-256 signing', 'packages/crypto/src/p256.ts', everySuite],
    ['auth contract', 'packages/auth/src/contracts/dpop-consumer.ts', everySuite],
    ['Wiki auth route', 'apps/wiki/src/app/api/auth/session/route.ts', ['cookie', 'dpop', 'wikiFixtures', 'wikiPages', 'wikiRouting', 'wikiLayout', 'crossZone']],
    ['Wiki gallery', 'apps/wiki/src/features/gallery/components/CharacterCard.tsx', ['wikiFixtures', 'wikiPages', 'wikiRouting', 'wikiLayout', 'crossZone']],
    ['Workshop loader', 'apps/scripts/src/entrypoints/workshop-controller.ts', ['runtime', 'crossZone']],
    ['Character Creator loader', 'apps/scripts/src/entrypoints/character-creator.ts', ['crossZone']],
    ['cookie fixture', 'e2e/fixtures/cookie-auth-browser.ts', ['cookie']],
    ['DPoP spec', 'e2e/auth/workshop-login.acceptance.ts', ['dpop']],
    ['composition spec', 'apps/workshop/tooling/testing/browser-tests/composition/preview-panel.spec.ts', ['composition']],
    ['Wiki fixtures spec', 'e2e/mobile-controls.spec.ts', ['wikiFixtures']],
    ['Wiki page spec', 'e2e/wiki-sidebar-reflow.spec.ts', ['wikiPages']],
    ['Wiki routing spec', 'e2e/gallery-modal-routing.spec.ts', ['wikiRouting']],
    ['Wiki layout spec', 'e2e/modal-layout-parity.spec.ts', ['wikiLayout']],
    ['modal fixture', 'e2e/fixtures/modal-layout-server.ts', ['wikiLayout', 'wikiFixtures']],
    ['Playwright retries', 'packages/config/testing/playwright.ts', everySuite],
    ['shared TypeScript configuration', 'packages/config/tsconfig/base.json', everySuite],
  ])('reruns only the browser suites that load the %s', (_, file, expected) => {
    const tasks = browserSuiteTasks();
    const selected = everySuite.filter((suite) => hashedFiles(tasks, browserSuites[suite]).has(resolve(root, file)));
    expect(existsSync(resolve(root, file)), file).toBe(true);
    expect(selected).toEqual(everySuite.filter((suite) => expected.includes(suite)));
  });

  it('validates generated versions before building Catalog data', () => {
    expect(rootPackage.scripts?.['build:data'])
      .toMatch(/^pnpm\s+--filter\s+@daoyuan\/card-data\s+validate:version-artifacts\s*&&/u);
    expect(cardDataPackage.scripts?.['validate:version-artifacts']).toContain('--check');
  });

  it('shares non-mutating Catalog freshness validation with builds and checks', () => {
    expect(cardDataPackage.scripts?.build).toMatch(/^pnpm\s+validate:version-artifacts$/u);
    expect(dataPackage.scripts?.build).toContain('build-data.integration.test.ts');
    expect(dataPackage.scripts?.['test:unit'])
      .toContain('--exclude src/build/build-data.integration.test.ts');
    for (const dataTurbo of [appTurbo.data, appTurbo.cardData]) {
      expect(dataTurbo.tasks?.build).toMatchObject({
        dependsOn: [],
        outputs: [],
        passThroughEnv: [],
      });
      expect(dataTurbo.tasks?.['test:unit']?.dependsOn)
        .toEqual(expect.arrayContaining(['transit', 'build']));
    }
    // Card Data generation reads the base-card source exports owned by Data.
    expect(appTurbo.cardData.tasks?.build?.inputs)
      .toContain('$TURBO_ROOT$/packages/data/data/cards/**');
    expect(appTurbo.scripts.tasks?.['build:script']?.dependsOn).toContain('^build');
    expect(appTurbo.scripts.tasks?.['build:script']?.dependsOn).not.toContain('build:data');
  });

  it('defaults to Cloudflare and selects one consistent build provider', () => {
    expect(rootPackage.scripts?.build?.split(/\s+/u)).toContain('build:cloudflare');
    expect(rootPackage.scripts?.dev).toBe('pnpm -s daoyuan dev start');
    const cloudflare = rootPackage.scripts?.['build:cloudflare']?.split(/\s+/u);
    for (const zone of ['WIKI', 'WORKSHOP']) {
      expect(cloudflare).toContain(`DAOYUAN_${zone}_PLATFORM_PROVIDER=cloudflare`);
    }
    expect(rootPackage.scripts).not.toHaveProperty('build:vercel');
    expect(rootPackage.scripts).not.toHaveProperty('verify:vercel');
    expect(rootPackage.scripts).not.toHaveProperty('verify:vercel:optional');
  });

  it('preserves the supported public commands without duplicating their implementations', () => {
    for (const command of [
      'build:data',
      'build:script',
      'generate:redis-scripts',
    ]) {
      expect(rootPackage.scripts).toHaveProperty(command);
    }
  });

  it('keeps operator entrypoints the daoyuan CLI owns retired', () => {
    const packages = {
      root: rootPackage,
      workshop: workshopPackage,
      wiki: readJson<PackageJson>('apps/wiki/package.json'),
      notifications: readJson<PackageJson>('apps/notification-worker/package.json'),
      checkIp: readJson<PackageJson>('apps/check-ip/package.json'),
      scripts: scriptsPackage,
      data: dataPackage,
      cardData: cardDataPackage,
      responseStore: readJson<PackageJson>('tooling/response-store/package.json'),
    };
    const retired = {
      root: [
        'sync:images:r2', 'sync:image:clean', 'sync:site:waf', 'response-store:retention',
        'sync:script:cdn-cache', 'release:script:preview', 'release:script:prod',
        'deploy:wiki:check:preview', 'deploy:wiki:check:production',
        'deploy:notifications:check:preview', 'deploy:notifications:check:production', 'deploy:check-ip:check',
        'validate:runtime-env', 'sync:applause:waf', 'migrate:applause:global-limiter', 'publish:script',
        'validate:agent-friendly',
        // Game version maintenance is `daoyuan version …`.
        'generate:versions', 'validate:versions', 'validate:catalog-versions', 'generate:term-summaries',
        // Local servers are `daoyuan dev start`.
        'dev:cloudflare', 'dev:wiki', 'dev:workshop:cloudflare', 'dev:scripts', 'dev:check-ip', 'dev:clean',
        ...['preview', 'production'].flatMap((target) => [
          `workshop:db:rebaseline:${target}`,
          `workshop:deploy:check:cloudflare:${target}`, `workshop:smoke:revalidation:${target}`,
          `workshop:sync:private-cors:${target}`, `workshop:sync:public-cors:${target}`,
          `workshop:bootstrap-admin:${target}`, `workshop:grant-moderator:${target}`, `workshop:grant-admin:${target}`,
        ]),
      ],
      workshop: [
        'db:bootstrap-admin', 'db:grant-moderator', 'db:grant-admin', 'sync:artifact:waf', 'set:artifact:waf-emergency',
        'db:verify-rebaseline:pg17',
        ...['preview', 'production'].flatMap((target) => [
          `db:rebaseline:${target}`, `env:run:${target}`, `registry:adopt-current:${target}`,
          `sync:script-review-sdk:${target}`,
          `deploy:check:cloudflare:${target}`, `smoke:revalidation:${target}`, `db:preflight:${target}`,
          `db:verify-remote:${target}`, `db:migrate:${target}`, `sync:script-review-lifecycle:${target}`,
          `sync:private-cors:${target}`, `sync:public-cors:${target}`,
        ]),
      ],
      wiki: [
        'sentry:release:reconcile', 'sync:site:waf', 'validate:runtime-env',
        'sync:applause:waf', 'migrate:applause:global-limiter', 'upload:fonts', 'validate:agent-friendly',
        ...['preview', 'production'].flatMap((target) => [`cf:check:${target}`, `cf:rollback:${target}`]),
      ],
      notifications: ['cf:check:preview', 'cf:check:production'],
      checkIp: ['cf:check'],
      scripts: ['sync:script:cdn-cache', 'release:script:preview', 'release:script:prod', 'publish:script'],
      data: ['sync:images:r2', 'sync:image:clean', 'validate:versions', 'generate:term-summaries'],
      cardData: ['generate:versions'],
      responseStore: ['retention'],
    } as const;
    for (const [name, commands] of Object.entries(retired)) {
      for (const command of commands) {
        expect(packages[name as keyof typeof packages].scripts, `${name} ${command}`).not.toHaveProperty(command);
      }
    }
  });

  it('makes every Workshop deployment command provider- and target-explicit', () => {
    const actions = {
      prepare: 'prepare',
      publish: 'publish',
      deploy: 'deploy',
    } as const;

    for (const target of ['preview', 'production'] as const) {
      for (const [commandAction, runnerAction] of Object.entries(actions)) {
        const workspaceName = commandAction === 'deploy'
          ? `deploy:cloudflare:${target}`
          : `deploy:${commandAction}:cloudflare:${target}`;
        const rootName = `workshop:${workspaceName}`;

        expect(workshopPackage.scripts?.[workspaceName]?.split(/\s+/u).slice(-3))
          .toEqual([runnerAction, 'cloudflare', target]);
        expect(rootPackage.scripts?.[rootName]?.split(/\s+/u)).toContain(workspaceName);
      }
    }
    const retiredWorkshopCommands = Object.keys({
      ...rootPackage.scripts,
      ...workshopPackage.scripts,
    }).filter((name) => (
      /(?:^|:)vercel(?::|$)/u.test(name)
      && (name.startsWith('workshop:') || name.startsWith('dev:workshop')
        || Object.hasOwn(workshopPackage.scripts ?? {}, name))
    ));
    expect(retiredWorkshopCommands).toEqual([]);

    for (const ambiguousName of [
      'deploy:workshop',
      'deploy:workshop:prepare',
      'deploy:workshop:publish',
      'deploy:workshop:check',
    ]) {
      expect(rootPackage.scripts).not.toHaveProperty(ambiguousName);
    }
  });

  it('keeps retired Workshop Registry operators absent', () => {
    for (const removedCommand of [
      'workshop:registry:publish:cloudflare:preview',
      'workshop:registry:publish:cloudflare:production',
      'workshop:registry:publish:vercel:production',
      'workshop:registry:rebuild-empty:cloudflare:preview',
      'workshop:registry:rebuild-empty:cloudflare:production',
    ]) {
      expect(rootPackage.scripts).not.toHaveProperty(removedCommand);
    }
    for (const removedCommand of [
      'registry:rebuild-empty:cloudflare:preview',
      'registry:rebuild-empty:cloudflare:production',
    ]) {
      expect(workshopPackage.scripts).not.toHaveProperty(removedCommand);
    }
    for (const ambiguousName of [
      'publish:registry:preview',
      'publish:registry:prod',
      'workshop:rebuild-empty-registry:preview',
    ]) {
      expect(rootPackage.scripts).not.toHaveProperty(ambiguousName);
    }
  });

  it('keeps CDN writes behind the daoyuan CLI', () => {
    const externalWriteCommands = Object.entries(scriptsPackage.scripts ?? {})
      .filter(([, command]) => (
        command.includes('publish-script-assets')
        || command.includes('release-script-assets')
        || command.includes('sync-script-cdn-cache')
      ))
      .map(([name]) => name)
      .sort();

    expect(externalWriteCommands).toEqual([]);
    for (const name of ['build', 'build:script', 'build:test-assets', 'dev', 'preview']) {
      expect(scriptsPackage.scripts?.[name] ?? '').not.toMatch(
        /publish-script-assets|release-script-assets/u,
      );
    }
    for (const config of vercelConfigs) {
      expect(config.buildCommand ?? '').not.toMatch(/publish|release:script/u);
    }
  });

  it('keeps privileged Workshop operations out of build and development commands', () => {
    const forbidden = /db:migrate|run-migrations|db:bootstrap-admin|grant-role|publish-registry/u;

    for (const name of [
      'build',
      'dev:cloudflare',
      'preview:cloudflare',
      'preview:vinext-auth',
    ]) {
      expect(workshopPackage.scripts?.[name] ?? '').not.toMatch(forbidden);
    }
    for (const config of vercelConfigs) {
      expect(config.buildCommand ?? '').not.toMatch(forbidden);
    }
  });

  it('keeps database migration commands explicit and forward-only', () => {
    const commands = [workshopPackage, databasePackage].flatMap(scriptValues).join('\n');

    expect(commands).not.toMatch(/drizzle-kit (?:migrate|push)/u);
    expect(databasePackage.scripts).toHaveProperty('db:check');
  });

  it('captures public build inputs without putting secrets in cache keys', () => {
    const buildEnvByZone = {
      wiki: appTurbo.wiki.tasks?.build?.env ?? [],
      workshop: appTurbo.workshop.tasks?.build?.env ?? [],
      scripts: appTurbo.scripts.tasks?.build?.env ?? [],
    };

    for (const buildEnv of Object.values(buildEnvByZone)) {
      expect(buildEnv).toEqual(expect.arrayContaining([
        'CI',
        'NODE_ENV',
        'SOURCE_DATE_EPOCH',
      ]));
    }
    expect(buildEnvByZone.scripts).toContain('VERCEL_ENV');
    expect(buildEnvByZone.wiki).toContain('DAOYUAN_ENVIRONMENT');
    expect(buildEnvByZone.wiki).not.toContain('VERCEL_ENV');
    expect(buildEnvByZone.workshop).toContain('DAOYUAN_ENVIRONMENT');
    expect(buildEnvByZone.workshop).not.toContain('VERCEL_ENV');

    expect(buildEnvByZone.wiki).toEqual(expect.arrayContaining([
      'CLOUDFLARE_WEB_ANALYTICS_TOKEN',
      'DAOYUAN_ASSET_ORIGIN',
      'DAOYUAN_ENVIRONMENT',
      'DAOYUAN_WIKI_PLATFORM_PROVIDER',
      'DAOYUAN_WORKSHOP_ZONE_ENABLED',
      'DAOYUAN_SCRIPTS_ZONE_ENABLED',
      'WORKSHOP_ZONE_ORIGIN',
      'SCRIPTS_ZONE_ORIGIN',
    ]));
    expect(buildEnvByZone.workshop).toContain('DAOYUAN_WORKSHOP_ZONE_ENABLED');
    expect(buildEnvByZone.scripts).toContain('DAOYUAN_SCRIPTS_ZONE_ENABLED');

    const cacheKeyEnvironment = [
      ...(turbo.globalEnv ?? []),
      ...(turbo.tasks?.build?.env ?? []),
      ...Object.values(buildEnvByZone).flat(),
      ...(appTurbo.scripts.tasks?.['build:script']?.env ?? []),
    ];
    for (const secret of [
      'DAOYUAN_AUTH_SESSION_SECRET',
      'DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING',
      'DAOYUAN_WORKSHOP_PUBLISHER_HMAC_KEY',
      'STORAGE_PREVIEW_DATABASE_URL',
      'STORAGE_PROD_DATABASE_URL',
    ]) expect(cacheKeyEnvironment).not.toContain(secret);
    expect(cacheKeyEnvironment).not.toContain('VERCEL_DEPLOYMENT_ID');
    expect(cacheKeyEnvironment).not.toContain('VERCEL_URL');
  });

  it('hashes the env files every App build loads', () => {
    // Next.js, Vinext and the App build tooling load an App's dotenv files, named
    // by hashed selections such as the Next.js mode and CLOUDFLARE_ENV, so a build
    // hashes all of them except the checked-in templates, which no build reads.
    // Apps with a Cloudflare compilation build through the Cloudflare Vite plugin,
    // which also copies `.dev.vars*` into the Worker's output.
    const apps = readdirSync(resolve(root, 'apps'))
      .filter((dir) => existsSync(resolve(root, 'apps', dir, 'package.json')));
    const taskNames = new Set([
      ...Object.keys(turbo.tasks ?? {}),
      ...apps.filter((dir) => existsSync(resolve(root, 'apps', dir, 'turbo.json')))
        .flatMap((dir) => Object.keys(readJson<TurboConfig>(`apps/${dir}/turbo.json`).tasks ?? {})),
    ]);
    const graph = JSON.parse(execFileSync(resolve(root, 'node_modules/.bin/turbo'), [
      'run', ...taskNames, '--filter=./apps/*', '--dry=json',
    ], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })) as { tasks: Array<DryRunTask & {
      package: string;
      task: string;
      resolvedTaskDefinition: { inputs: string[] };
    }> };
    const appTasks = graph.tasks.filter((task) => (
      task.directory.startsWith('apps/') && task.command !== '<NONEXISTENT>'
    ));
    const byId = new Map(appTasks.map((task) => [task.taskId, task]));
    const cloudflare = new Set(appTasks
      .filter((task) => task.task === 'build:cloudflare:compile')
      .map((task) => task.package));
    const envFiles = (task: (typeof appTasks)[number]) => task.resolvedTaskDefinition.inputs
      .filter((glob) => /^!?\.(?:env|dev\.vars)/u.test(glob)).sort();
    const expected = (pkg: string) => [
      '.env*', '!.env*.example', ...(cloudflare.has(pkg) ? ['.dev.vars*'] : []),
    ].sort();
    for (const dir of apps) {
      const manifest = readJson<PackageJson & { name: string }>(`apps/${dir}/package.json`);
      for (const name of ['build', 'build:script', 'build:cloudflare:compile']) {
        if (manifest.scripts?.[name] === undefined) continue;
        const task = byId.get(`${manifest.name}#${name}`)!;
        expect(envFiles(task), task.taskId).toEqual(expected(manifest.name));
      }
    }
    // Other App tasks that build, such as the Workshop Cloudflare preview suite,
    // hash the same files.
    for (const task of appTasks) {
      if (envFiles(task).length > 0) expect(envFiles(task), task.taskId).toEqual(expected(task.package));
    }
  });

  it('keeps Cloudflare Workflow orchestration tests in the Workshop gate', () => {
    expect(workshopPackage.scripts).toHaveProperty('test:workflow:cloudflare');
    expect(workshopPackage.scripts?.test).toContain('test:workflow:cloudflare');
    expect(workshopPackage.scripts).not.toHaveProperty('test:workflow');
    expect(rootPackage.scripts).not.toHaveProperty('test:workflow');
  });

  it('declares all verification tasks and their cache inputs', () => {
    const complete = [
      rootPackage.scripts?.['check:static'],
      rootPackage.scripts?.['check:test'],
    ].join(' ');
    // The message hook runs the checker directly, so a commit made before the install finished still reads it.
    expect(readFileSync(resolve(root, '.husky/commit-msg'), 'utf8'))
      .toBe('node tooling/verification/commit-message/check.mjs "$1"\n');
    expect(rootPackage.scripts?.['check:related']).toBe('tsx tooling/verification/check-affected.ts --related');
    expect(rootPackage.scripts?.check).toBe('pnpm check:static && pnpm check:test');
    expect(complete.split(/\s+/u)).toEqual(expect.arrayContaining([...staticTasks, ...testTasks]));
    expect(complete).not.toMatch(/--affected|--filter/u);
    // The affected gate runs both stages itself, filtered or on every workspace.
    expect(rootPackage.scripts?.['check:affected']).toBe('tsx tooling/verification/check-affected.ts');
    expect(turbo.globalDependencies).toBeUndefined();
    // Workspace tasks never wait for upstream tasks; the transit chain alone
    // carries upstream sources into their cache keys. Downstream workspaces
    // never load upstream tests, Turbo or agent configuration, so editing
    // one keeps dependents cached. Stylesheets travel on their own chain,
    // which only the tasks that load them follow.
    const agentConfiguration = ['!**/.claude/**', '!**/AGENTS.md', '!**/CLAUDE.md'];
    expect(turbo.tasks?.transit).toEqual({
      dependsOn: ['^transit'],
      env: ['!NEXT_PUBLIC_*'],
      inputs: expect.arrayContaining([
        '$TURBO_DEFAULT$',
        ...agentConfiguration,
        '!**/__fixtures__/**',
        '!**/__tests__/**',
        '!**/*.test.*',
        '!**/*.spec.*',
        '!turbo.json',
        '!src/**/*.css',
      ]),
    });
    expect(turbo.tasks?.stylesheets).toEqual({ dependsOn: ['^stylesheets'], inputs: ['src/**/*.css'] });
    // A workspace's own sources and stylesheets, without its upstream chain,
    // for browser suites that bundle only part of a package's dependencies.
    expect(turbo.tasks?.sources).toEqual({
      env: turbo.tasks?.transit?.env,
      inputs: turbo.tasks?.transit?.inputs?.filter((input) => input !== '!src/**/*.css'),
    });
    expect(appTurbo.previewer.tasks?.sources).toEqual(appTurbo.previewer.tasks?.transit);
    for (const task of ['build', 'lint', 'typecheck', 'test:unit']) {
      expect(turbo.tasks?.[task]?.inputs, task)
        .toEqual(expect.arrayContaining(agentConfiguration));
    }
    // Test helpers stay out of `transit`; static checks reach them through `^testing`.
    expect(turbo.tasks?.typecheck?.dependsOn).toEqual(['transit', '^testing']);
    // The App typechecks run Verification's runner by path, without depending on the package.
    for (const app of [appTurbo.wiki, appTurbo.workshop]) {
      expect(app.tasks?.typecheck?.inputs).toContain('$TURBO_ROOT$/tooling/verification/run-parallel.ts');
    }
    // Static E2E checks use package contracts; dynamic App reads belong to browser tasks.
    for (const task of ['typecheck', 'lint']) {
      expect(appTurbo.e2e.tasks?.[task]?.dependsOn).toBeUndefined();
      expect(appTurbo.e2e.tasks?.[task]?.inputs).toEqual(expect.arrayContaining([
        '$TURBO_EXTENDS$', '$TURBO_ROOT$/playwright.config.ts',
      ]));
    }
    expect(turbo.globalEnv).toBeUndefined();
    // Each workspace registers its boundaries in module-boundaries.ts. Lint
    // reads its own registry and, through ^boundaries, those of its direct
    // workspace dependencies; other tasks never hash a registry.
    expect(turbo.tasks?.boundaries).toEqual({ inputs: ['module-boundaries.ts', 'package.json'], env: ['!NEXT_PUBLIC_*'] });
    for (const task of ['build', 'build:data', 'transit', 'typecheck', 'test:unit']) {
      expect(turbo.tasks?.[task]?.inputs, task).toContain('!module-boundaries.ts');
    }
    expect(appTurbo.scripts.tasks?.['build:script']?.inputs).toContain('!module-boundaries.ts');
    expect(turbo.tasks?.lint?.inputs).not.toContain('!module-boundaries.ts');
    // Frozen-fixture registrations are read only by Verification, which
    // typechecks them and runs the inventory over every workspace.
    for (const task of ['build', 'build:data', 'transit', 'lint', 'typecheck', 'test:unit']) {
      expect(turbo.tasks?.[task]?.inputs, task).toContain('!frozen-fixtures.ts');
    }
    expect(appTurbo.scripts.tasks?.['build:script']?.inputs).toContain('!frozen-fixtures.ts');
    expect(appTurbo.scripts.tasks?.['build:script']?.inputs).toContain('!knip.workspace.ts');
    // Knip declarations are read only by Verification, which typechecks them
    // and runs Knip. E2E and Dev tooling lint their whole directory, so lint
    // hashes them; no other task does, and none reaches a dependent.
    for (const task of ['build', 'build:data', 'transit', 'typecheck', 'test:unit']) {
      expect(turbo.tasks?.[task]?.inputs, task).toContain('!knip.workspace.ts');
    }
    expect(turbo.tasks?.lint?.inputs).not.toContain('!knip.workspace.ts');
    // A workspace's lint ratchet baseline is read only by its lint, so a pruned
    // entry reruns that lint and nothing else.
    for (const task of ['build', 'build:data', 'transit', 'typecheck', 'test:unit']) {
      expect(turbo.tasks?.[task]?.inputs, task).toContain('!lint-baseline.json');
    }
    expect(appTurbo.scripts.tasks?.['build:script']?.inputs).toContain('!lint-baseline.json');
    expect(turbo.tasks?.lint?.inputs).not.toContain('!lint-baseline.json');
    // So are a workspace's own Oxlint overrides; the root configuration stays an input of every lint.
    for (const task of ['build', 'build:data', 'transit', 'typecheck', 'test:unit']) {
      expect(turbo.tasks?.[task]?.inputs, task).toContain('!oxlint-overrides.json');
    }
    expect(appTurbo.scripts.tasks?.['build:script']?.inputs).toContain('!oxlint-overrides.json');
    expect(turbo.tasks?.lint?.inputs).not.toContain('!oxlint-overrides.json');
    expect(turbo.tasks?.lint).toMatchObject({
      dependsOn: ['transit', '^boundaries', '^testing'],
      inputs: expect.arrayContaining([
        '$TURBO_ROOT$/.oxlintrc.json',
        '$TURBO_ROOT$/tooling/verification/lint.mjs',
        '$TURBO_ROOT$/tooling/verification/workspace-dirs.mjs',
        '$TURBO_ROOT$/tooling/verification/lint-config/oxlint.mjs',
        '$TURBO_ROOT$/tooling/verification/oxlint-boundaries.mjs',
        '$TURBO_ROOT$/tooling/verification/oxlint-compat.mjs',
        '$TURBO_ROOT$/tooling/verification/typed-rule-parser.mjs',
        '$TURBO_ROOT$/tooling/verification/isolate-state/eslint-plugin.mjs',
        '$TURBO_ROOT$/tooling/verification/effect-rules/effect-bindings.mjs',
        '$TURBO_ROOT$/tooling/verification/effect-rules/oxlint-plugin.mjs',
        '$TURBO_ROOT$/tooling/verification/lint-baseline/baseline.mjs',
        '$TURBO_ROOT$/tooling/verification/module-boundaries/app-entries.ts',
        '$TURBO_ROOT$/tooling/verification/module-boundaries/entry-selection.ts',
        '$TURBO_ROOT$/tooling/verification/module-boundaries/package-entries.ts',
        '$TURBO_ROOT$/tooling/verification/module-boundaries/workspaces.ts',
        '$TURBO_ROOT$/tooling/verification/module-boundaries/eslint-plugin.mjs',
        '$TURBO_ROOT$/tooling/verification/module-boundaries/import-policy.ts',
        '$TURBO_ROOT$/tooling/build-analysis/src/module-resolver.ts',
        '$TURBO_ROOT$/tsconfig.json',
      ]),
    });
    for (const unscoped of [
      '$TURBO_ROOT$/tooling/verification/module-boundaries/config.ts',
      '$TURBO_ROOT$/apps/*/package.json',
      '$TURBO_ROOT$/packages/*/package.json',
      '$TURBO_ROOT$/tooling/*/package.json',
    ]) {
      expect(turbo.tasks?.lint?.inputs).not.toContain(unscoped);
    }
    expect(appTurbo.verification.tasks?.typecheck?.inputs).toEqual(expect.arrayContaining([
      '$TURBO_EXTENDS$',
      '$TURBO_ROOT$/apps/*/module-boundaries.ts',
      '$TURBO_ROOT$/packages/*/module-boundaries.ts',
      '$TURBO_ROOT$/tooling/*/module-boundaries.ts',
      '$TURBO_ROOT$/apps/*/frozen-fixtures.ts',
      '$TURBO_ROOT$/packages/*/frozen-fixtures.ts',
      '$TURBO_ROOT$/e2e/knip.workspace.ts',
      '$TURBO_ROOT$/apps/*/knip.workspace.ts',
      '$TURBO_ROOT$/packages/*/knip.workspace.ts',
      '$TURBO_ROOT$/tooling/*/knip.workspace.ts',
    ]));
    expect(turbo.tasks?.['validate:module-boundaries']).toBeUndefined();
    expect(appTurbo.verification.tasks?.['validate:module-boundaries'])
      .toMatchObject({
      inputs: expect.arrayContaining([
        '$TURBO_ROOT$/pnpm-lock.yaml',
        '$TURBO_ROOT$/tsconfig.json',
        '$TURBO_ROOT$/*/src/**',
        '$TURBO_ROOT$/apps/*/package.json',
        '$TURBO_ROOT$/packages/*/package.json',
        '$TURBO_ROOT$/tooling/*/package.json',
        '$TURBO_ROOT$/apps/*/src/**',
        '$TURBO_ROOT$/apps/*/tooling/**',
        '$TURBO_ROOT$/packages/previewer/generated/**',
        '$TURBO_ROOT$/packages/*/src/**',
        '$TURBO_ROOT$/packages/database/tooling/**',
        '$TURBO_ROOT$/packages/data/generated/**',
        '$TURBO_ROOT$/packages/config/testing/**',
        '$TURBO_ROOT$/tooling/*/src/**',
        '$TURBO_ROOT$/pnpm-workspace.yaml',
        '$TURBO_ROOT$/*/module-boundaries.ts',
        '$TURBO_ROOT$/*/*/module-boundaries.ts',
        '$TURBO_ROOT$/tooling/verification/module-boundaries/**',
        '$TURBO_ROOT$/tooling/build-analysis/src/import-graph.ts',
        '$TURBO_ROOT$/tooling/build-analysis/src/module-resolver.ts',
        '!$TURBO_ROOT$/**/__fixtures__/**',
        '!$TURBO_ROOT$/**/__tests__/**',
        '!$TURBO_ROOT$/**/*.test.{ts,tsx,mts,cts,js,jsx,mjs,cjs}',
        '!$TURBO_ROOT$/**/*.spec.{ts,tsx,mts,cts,js,jsx,mjs,cjs}',
        '!$TURBO_ROOT$/*/src/**/.*/**',
        '!$TURBO_ROOT$/apps/*/src/**/.*/**',
      ]),
    });
    expect(appTurbo.verification.tasks?.['validate:module-boundaries']?.cache)
      .not.toBe(false);
    // Verification's repository suites read files outside the workspace, so
    // each task's inputs name the files its Vitest project reads. A suite that
    // loads only part of Verification's dependencies names their transits
    // instead of Verification's own.
    for (const task of verificationTestTasks) {
      expect(appTurbo.verification.tasks?.[task]?.dependsOn, task)
        .toEqual(expect.arrayContaining([expect.stringMatching(/^(?:transit|@daoyuan\/config#transit)$/u)]));
      expect(appTurbo.verification.tasks?.[task]?.env, task).toEqual(expect.arrayContaining(['CI', 'NODE_ENV']));
      expect(appTurbo.verification.tasks?.[task]?.cache, task).not.toBe(false);
    }
    // Turbo's task graph and Markdown link targets depend on which paths exist,
    // not on what the files say, so those suites hash the path inventory and
    // the configuration they read rather than every file of every workspace.
    const inventoried = verificationTestTasks
      .filter((task) => appTurbo.verification.tasks?.[task]?.env?.includes(pathInventoryVariable));
    expect(inventoried).toEqual(['test:repo-tasks', 'test:repo-docs']);
    for (const task of inventoried) {
      for (const tree of ['apps', 'e2e', 'packages', 'tooling']) {
        expect(appTurbo.verification.tasks?.[task]?.inputs, task).not.toContain(`$TURBO_ROOT$/${tree}/**`);
      }
    }
    expect(appTurbo.verification.tasks?.['test:repo-tasks']?.inputs).toEqual(expect.arrayContaining([
      '$TURBO_DEFAULT$',
      '$TURBO_ROOT$/.gitignore',
      '$TURBO_ROOT$/.husky/*',
      '$TURBO_ROOT$/package.json',
      '$TURBO_ROOT$/turbo.json',
      '$TURBO_ROOT$/apps/*/package.json',
      '$TURBO_ROOT$/apps/*/turbo.json',
    ]));
    expect(turbo.tasks?.['test:unit']).toMatchObject({
      dependsOn: ['transit', '^testing'],
      env: ['CI', 'NODE_ENV'],
      inputs: expect.arrayContaining([
        '$TURBO_DEFAULT$',
        '$TURBO_ROOT$/packages/config/testing/**',
      ]),
    });
    for (const unitTestPackage of unitTestPackages) {
      expect(unitTestPackage.scripts?.['test:unit']).toBeTruthy();
    }
    expect(appTurbo.previewer.tasks?.['test:resolver-wasm']?.inputs).toContain(
      '!solver/target/**',
    );
    expect(appTurbo.workshop.tasks?.['test:workflow:cloudflare']).toMatchObject({
      dependsOn: ['transit', '^testing'],
      env: ['CI', 'NODE_ENV'],
      inputs: expect.arrayContaining([
        '$TURBO_DEFAULT$',
        '$TURBO_ROOT$/packages/config/testing/**',
      ]),
    });
    for (const task of testTasks) expect(rootPackage.scripts?.['check:test']).toContain(task);
    for (const pkg of [e2ePackage, devToolingPackage]) {
      expect(pkg.scripts).toHaveProperty('typecheck');
      expect(pkg.scripts).toHaveProperty('lint');
    }
  });

  // Read the selection without rehashing the workspace for every filter.
  const selectedBy = (filters: readonly string[]) => new Set(Array.from(
    gate([...filters, '--graph']).matchAll(/"\[root\] ([^"]+#[^"]+)"/gu),
    (node) => node[1]!,
  ));

  it('includes shared configuration in the unfiltered gate', () => {
    const graph = gateTasks();
    expect(selectedBy([])).toEqual(new Set(graph.map(({ taskId }) => taskId)));
    // Knip reads GitHub workflows and .gitignore; the CLI
    // suite imports every declaration, which reads its App's Wrangler file.
    expect([...hashedFiles(graph, '@daoyuan/verification#validate:unused')]).toEqual(expect.arrayContaining(
      ['.github/workflows/check.yml', '.gitignore'].map((file) => resolve(root, file)),
    ));
    // The lint ratchet suites read the root Oxlint configuration.
    expect(hashedFiles(graph, '@daoyuan/verification#test:repo-config')).toContain(resolve(root, '.oxlintrc.json'));
    // lint-config checks every workspace's Effect exemptions and baselines, so a
    // change to either reruns it.
    for (const file of ['packages/script-review/oxlint-overrides.json', 'packages/ui/lint-baseline.json']) {
      expect(hashedFiles(graph, '@daoyuan/verification#test:repo-config'), file).toContain(resolve(root, file));
    }
    expect([...hashedFiles(graph, '@daoyuan/ops-cli#test:unit')]).toEqual(expect.arrayContaining(
      ['apps/wiki/wrangler.jsonc', 'tooling/data-operations/daoyuan.config.ts'].map((file) => resolve(root, file)),
    ));
    // The first hashing dry run of the whole gate plus its task graph.
  }, 90_000);

  // A workspace change selects it and its dependents, as `...[<base>]` does.
  const filterSelection = (workspace: string) => selectedBy([`--filter=...${workspace}`, '--filter=@daoyuan/verification']);

  it('widens the Verification gate for the shared lint launcher', () => {
    expect(skippedInput(['tooling/verification/lint.mjs'], gateTasks(), filterSelection('@daoyuan/verification')))
      .toMatch(/#lint, which the filter skips$/u);
  });

  it.each([
    ['@daoyuan/wiki', 'apps/wiki/daoyuan.config.ts'],
    ['@daoyuan/scripts', 'apps/scripts/wrangler.jsonc'],
  ])('widens the %s gate for inputs read by the CLI', (workspace, file) => {
    // Deleting a file still affects a task whose declared glob names it.
    if (workspace === '@daoyuan/scripts') expect(existsSync(resolve(root, file))).toBe(false);
    expect(skippedInput([file], gateTasks(), filterSelection(workspace)))
      .toBe(`${file} is in the cache key of @daoyuan/ops-cli#test:unit, which the filter skips`);
  });

  it('keeps the Schema gate narrow when its dependents cover the change', () => {
    expect(skippedInput(['packages/schema/src/text.ts'], gateTasks(), filterSelection('@daoyuan/schema'))).toBeNull();
  });

  it('widens the Editor gate for shared lint rules only', () => {
    const selected = filterSelection('@daoyuan/editor');
    expect(skippedInput(['packages/editor/oxlint-overrides.json'], gateTasks(), selected)).toBeNull();
    expect(skippedInput(['.oxlintrc.json'], gateTasks(), selected)).toMatch(/#lint, which the filter skips$/u);
  });

  it('reruns only a workspace’s lint for its own Oxlint overrides, and every lint for shared ones', () => {
    const graph = gateTasks();
    const lints = graph.filter(({ taskId }) => taskId.endsWith('#lint'));
    expect(lints.length).toBeGreaterThan(60);
    // A shared rule, plugin or the composition itself is in every lint's cache key.
    for (const file of [
      '.oxlintrc.json',
      'tooling/verification/lint.mjs',
      'tooling/verification/lint-config/oxlint.mjs',
      'tooling/verification/effect-rules/oxlint-plugin.mjs',
    ]) {
      for (const { taskId } of lints) expect(hashedFiles(graph, taskId), `${taskId}: ${file}`).toContain(resolve(root, file));
    }
    // A workspace's overrides are in its own lint's cache key and those of the
    // repository scanners that read every file (and the lint-config suite, which
    // checks every workspace's Effect exemptions), never in a typecheck, build,
    // unit, probe or browser suite, directly or through a task it depends on.
    const scanners = ['test:repo-config', 'test:repo-sources', 'test:repo-references', 'validate:unused']
      .map((task) => `@daoyuan/verification#${task}`);
    const overrides = lints.filter(({ directory }) => existsSync(resolve(root, directory, 'oxlint-overrides.json')));
    expect(overrides.map(({ directory }) => directory)).toContain('packages/editor');
    for (const [tasks, everyLint] of [[graph, true], [browserSuiteTasks(), false]] as const) {
      const keys = tasks.map(({ taskId }) => [taskId, hashedFiles(tasks, taskId)] as const);
      for (const { taskId: lint, directory } of overrides) {
        const file = resolve(root, directory, 'oxlint-overrides.json');
        const reached = keys.filter(([, files]) => files.has(file)).map(([taskId]) => taskId)
          .filter((taskId) => !scanners.includes(taskId));
        // The browser run selects a few workspaces, so it may not include this lint.
        expect(reached, file).toEqual(everyLint || reached.length > 0 ? [lint] : []);
      }
    }
  });

  it('keys the native lint smoke on the workspace overrides its fixtures load', () => {
    // Each workspace path's overrides apply when the smoke lints a fixture or
    // file there through lint.mjs or the staged check, so its cache key must hold them.
    const smoke = readFileSync(resolve(root, 'tooling/verification/tests/native-lint.smoke.test.ts'), 'utf8');
    const workspaces = new Set(Array.from(smoke.matchAll(/'((?:apps|packages|tooling)\/[^/']+)\/[^']*'/gu), (match) => match[1]!));
    const overrides = [...workspaces].map((workspace) => resolve(root, workspace, 'oxlint-overrides.json')).filter((file) => existsSync(file));
    expect(overrides.map((file) => file.slice(root.length + 1)).sort()).toEqual([
      'packages/character-creator/oxlint-overrides.json',
      'packages/effect-kit/oxlint-overrides.json',
    ]);
    const { tasks } = JSON.parse(execFileSync(resolve(root, 'node_modules/.bin/turbo'), [
      'run', 'test:smoke:native-lint', '--filter=@daoyuan/verification', '--dry=json',
    ], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })) as { tasks: DryRunTask[] };
    const files = hashedFiles(tasks, '@daoyuan/verification#test:smoke:native-lint');
    for (const file of overrides) expect(files, file).toContain(file);
  });

  it('caches the generated preview fixture but always checks external fixtures', () => {
    const fixturePath = 'DAOYUAN_WORKSHOP_CLOUDFLARE_PREVIEW_FIXTURE_PATH';
    const external = appTurbo.workshop.tasks?.['test:e2e:cloudflare-preview'];
    const generated = appTurbo.workshop.tasks?.['test:e2e:cloudflare-preview:default'];

    expect(external?.cache).toBe(false);
    expect(external?.env).toContain(fixturePath);
    expect(generated).toBeDefined();
    expect(generated?.cache).not.toBe(false);
    expect(generated?.env).not.toContain(fixturePath);
  });

  it('keys the generated Workshop preview on its build and selected fixtures', () => {
    const files = hashedFiles(browserSuiteTasks(), '@daoyuan/workshop#test:e2e:cloudflare-preview:default');
    expect([...files]).toEqual(expect.arrayContaining([
      'apps/workshop/vite.config.ts',
      'apps/workshop/tooling/testing/browser-fixtures/cloudflare-preview/run-preview.ts',
      'apps/workshop/tooling/testing/browser-fixtures/public-production/public-production.spec.ts',
      'apps/workshop/tooling/testing/http/verify-public-route-semantics.ts',
      'tsconfig.json',
    ].map((file) => resolve(root, file))));
    expect(files).not.toContain(resolve(root, 'apps/workshop/tooling/testing/browser-tests/composition/preview-panel.spec.ts'));
  });

  it('shares static checks between developer and hosted environments without sharing environment-sensitive suites', () => {
    const hashes = (environment: NodeJS.ProcessEnv) => taskHashes(
      ['lint', 'typecheck', 'test:unit', '--filter=@daoyuan/wiki'], environment,
    );
    // Turbo infers public Next.js variables even on scriptless transit and boundary nodes.
    const local = hashes({ CI: undefined, NODE_ENV: undefined, NEXT_PUBLIC_SITE_URL: undefined, DAOYUAN_CI_TOOLCHAIN: undefined });
    const hosted = hashes({
      CI: 'true', NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://preview.example', DAOYUAN_CI_TOOLCHAIN: 'linux-x64',
    });
    for (const id of ['@daoyuan/wiki#lint', '@daoyuan/wiki#typecheck']) {
      expect(local.get(id), id).toBeDefined();
      expect(hosted.get(id), id).toBe(local.get(id));
    }
    expect(hosted.get('@daoyuan/wiki#test:unit')).not.toBe(local.get('@daoyuan/wiki#test:unit'));
  });

  it('invalidates Full and integrity results across runner toolchains without making builds depend on retries', () => {
    const targets = [
      ...new Set(fullWorkloads.flatMap(job => job.tasks)),
      'build:resolver-wasm', 'test:resolver-wasm', 'db:check', 'db:verify-current-lineage', 'db:verify-rebaseline',
    ];
    const runner = { DAOYUAN_CI_TOOLCHAIN: 'linux-x64', DAOYUAN_BROWSER_RETRIES: '1' };
    const ordinary = taskHashes(targets, runner);
    const changed = taskHashes(targets, { ...runner, DAOYUAN_CI_TOOLCHAIN: 'linux-arm64' });
    for (const [id, hash] of ordinary) expect(changed.get(id), id).not.toBe(hash);

    const strict = taskHashes([...wikiSuiteTasks, 'test:built-cache'], { ...runner, DAOYUAN_BROWSER_RETRIES: '0' });
    for (const id of [...wikiSuiteTasks.map((task) => `@daoyuan/e2e#${task}`), '@daoyuan/wiki#test:built-cache']) {
      expect(strict.get(id), id).not.toBe(ordinary.get(id));
    }
    const build = '@daoyuan/wiki#build:cloudflare:compile';
    expect(strict.get(build)).toBe(ordinary.get(build));
  });

  it('replays the Wiki built-cache suite from its Cloudflare compilation', () => {
    // One Turbo run, after clearing the output directory: a cache hit restores
    // files without removing others, and `pnpm build` writes the default-target
    // Worker into the same directory just before.
    expect(rootPackage.scripts?.['test:e2e:wiki-built-cache']).toBe(
      'rm -rf apps/wiki/dist && CLOUDFLARE_ENV=preview turbo run test:built-cache --filter=@daoyuan/wiki --output-logs=new-only',
    );
    expect(rootPackage.scripts?.['verify:local']?.split(' && ')).toContain('pnpm test:e2e:wiki-built-cache');
    // Node omits undefined values from a child's environment.
    const dryRun = (target: string | undefined) => new Map((JSON.parse(execFileSync(
      resolve(root, 'node_modules/.bin/turbo'),
      ['run', 'test:built-cache', 'test:wiki-interactions', '--dry=json'],
      {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, CLOUDFLARE_ENV: target },
        maxBuffer: 16 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )) as { tasks: Array<DryRunTask & {
      hash: string;
      resolvedTaskDefinition: { cache: boolean };
    }> }).tasks.map((task) => [task.taskId, task]));
    const preview = dryRun('preview');
    const production = dryRun(undefined);
    const compileId = '@daoyuan/wiki#build:cloudflare:compile';
    const suite = preview.get('@daoyuan/wiki#test:built-cache')!;
    const interactions = preview.get('@daoyuan/e2e#test:wiki-interactions')!;
    expect(interactions.dependencies).toEqual([compileId]);
    expect([...hashedFiles([...preview.values()], interactions.taskId)]).toEqual(expect.arrayContaining([
      'e2e/modal-paint-stability.spec.ts',
      'e2e/modal-portrait-switch.spec.ts',
      'e2e/wiki-gallery-reorder.spec.ts',
      'packages/config/testing/benchmark.ts',
      'packages/config/testing/text-contrast.ts',
    ].map((file) => resolve(root, file))));
    expect(suite.dependencies).toEqual([compileId]);
    expect(suite.resolvedTaskDefinition.cache).toBe(true);
    // The suite hashes its runner, fixtures and Playwright spec, never unit tests;
    // the compilation's hash carries the Worker's sources and build environment.
    expect([...hashedFiles([...preview.values()], suite.taskId)]).toEqual(expect.arrayContaining([
      'apps/wiki/tooling/testing/run-built-cache-acceptance.ts',
      'apps/wiki/src/shared/testing/workshop-datasets.ts',
      'e2e/fixtures/catalog-asset-origin-address.ts',
      'e2e/fixtures/settle.ts',
      'packages/config/testing/browser-fixture.ts',
      'e2e/wiki-prefetch-budget.spec.ts',
      'playwright.config.ts',
      'packages/content/src/wiki-dataset/identity.ts',
      'packages/ui/src/styles/tokens.css',
    ].map((file) => resolve(root, file))));
    expect(Object.keys(suite.inputs).filter((file) => /\.test\./u.test(file))).toEqual([]);
    // Preview and default-target compilations never share a cache entry.
    for (const taskId of [compileId, suite.taskId, interactions.taskId]) {
      expect(preview.get(taskId)!.hash, taskId).not.toBe(production.get(taskId)!.hash);
    }
  });

  it('replays each Wiki browser suite unless the stack it starts changes', () => {
    // Turbo tasks, so an unchanged branch replays them during full verification;
    // the runner sends its Playwright arguments to the suites they select.
    expect(rootPackage.scripts?.['test:e2e:wiki-apps']).toBe('tsx e2e/run-wiki-suites.ts');
    expect(rootPackage.scripts?.['verify:local']?.split(' && ')).toContain('pnpm test:e2e:wiki-apps');
    // Every test file the Wiki configuration finds runs in exactly one suite, so a
    // new one fails here instead of silently leaving every suite's hash and run.
    expect(unclassifiedSpecs(resolve(root, 'e2e'))).toEqual([]);
    const classified = Object.values(wikiSuites).flatMap((suite): readonly string[] => suite.specs);
    expect(new Set(classified).size).toBe(classified.length);
    expect(classified.filter((spec) => !existsSync(resolve(root, 'e2e', spec)))).toEqual([]);
    const tasks = browserSuiteTasks();
    const zoneSources = (zone: string) => resolve(root, `apps/${zone === 'notifications' ? 'notification-worker' : zone}/src`);
    for (const [name, suite] of Object.entries(wikiSuites)) {
      // The same run then measures the frame and long-task budgets on one worker,
      // after the main project, so they are gated without a second server start.
      expect(e2ePackage.scripts?.[`test:wiki-${name}`]).toBe(
        `DAOYUAN_E2E_SUITE=${name} DAOYUAN_E2E_OWN_SERVERS=true playwright test --config ../playwright.config.ts --project=chromium-mobile --project=chromium-mobile-performance`,
      );
      const files = [...hashedFiles(tasks, `@daoyuan/e2e#test:wiki-${name}`)];
      expect(files, name).toEqual(expect.arrayContaining([
        'playwright.config.ts', 'e2e/fixtures/wiki-suites.ts', 'packages/config/testing/browser-fixture.ts',
        ...suite.specs.map((spec) => `e2e/${spec}`),
      ].map((file) => resolve(root, file))));
      // Never another suite's specs, unit tests, other suites' entries or the operations CLI.
      expect(files.filter((file) => /\.spec\.ts$/u.test(file) && !suite.specs.some((spec) => file === resolve(root, 'e2e', spec))), name)
        .toEqual([]);
      expect(files.filter((file) => /\.test\.|\.acceptance\.|\/[^/]+\.playwright\.config\.|\/tooling\/daoyuan-ops-cli\//u.test(file)), name)
        .toEqual([]);
      // Server code only of the zones the suite starts; a zone's stylesheets may still style a fixture.
      for (const zone of ['wiki', 'workshop', 'scripts', 'check-ip', 'notifications'] as const) {
        const sources = files.filter((file) => file.startsWith(`${zoneSources(zone)}/`) && !file.endsWith('.css'));
        if ((suite.zones as readonly string[]).includes(zone)) expect(sources.length, `${name}: ${zone}`).toBeGreaterThan(0);
        else if (zone !== 'wiki' || name !== 'fixtures') expect(sources, `${name}: ${zone}`).toEqual([]);
      }
      // The launcher and the route warmup only matter where a zone starts.
      const launcher = ['e2e/fixtures/prewarm-development-routes.ts', 'tooling/dev/run-development.ts', 'turbo.json']
        .map((file) => resolve(root, file));
      expect(files.filter((file) => launcher.includes(file)).sort(), name).toEqual(suite.zones.length > 0 ? launcher : []);
    }
    expect([...hashedFiles(tasks, '@daoyuan/e2e#test:wiki-fixtures')]).toEqual(expect.arrayContaining([
      'apps/wiki/tooling/testing/browser-fixtures/changelog-virtualization/app.tsx',
    ].map((file) => resolve(root, file))));
    expect([...hashedFiles(tasks, '@daoyuan/e2e#test:wiki-pages')]).toEqual(expect.arrayContaining([
      'apps/wiki/src/app/globals.css',
      'packages/ui/src/styles/tokens.css',
      'e2e/fixtures/catalog-asset-origin.ts',
      'e2e/android/modal-display-analysis.ts',
    ].map((file) => resolve(root, file))));
    expect([...hashedFiles(tasks, '@daoyuan/e2e#test:wiki-cross-zone')]).toEqual(expect.arrayContaining([
      'apps/workshop/tooling/testing/browser-fixtures/cloudflare-preview/run-preview.ts',
      'apps/workshop/tooling/testing/e2e/workshop-tavern-browser-fixture.ts',
    ].map((file) => resolve(root, file))));
  });

  it('keeps resolver verification sensitive to generated artifact drift', () => {
    const verify = previewerPackage.scripts?.['verify:resolver-wasm'] ?? '';

    expect(previewerPackage.scripts?.['build:resolver-wasm']).toContain('workshop-resolver-bindgen');
    // A cache hit restores the generated outputs, so the drift check below
    // still compares them with the committed tree on every run.
    expect(verify).toMatch(/^turbo run build:resolver-wasm\b/u);
    expect(appTurbo.previewer.tasks?.['build:resolver-wasm']).toMatchObject({
      inputs: expect.arrayContaining(['solver/**', '!solver/target/**']),
      outputs: ['generated/resolver/**', 'generated/resolver-profile/**'],
    });
    expect(verify).toContain('git status --porcelain=v1 --untracked-files=all');
    expect(verify).toContain('-- generated/resolver');
    expect(verify).toContain('generated/resolver-profile');
  });

  it('passes the Cargo cache directory through without hashing it', () => {
    for (const task of ['build:resolver-wasm', 'test:resolver-wasm']) {
      expect(appTurbo.previewer.tasks?.[task]?.passThroughEnv).toContain('CARGO_TARGET_DIR');
      expect(appTurbo.previewer.tasks?.[task]?.env ?? []).not.toContain('CARGO_TARGET_DIR');
    }
    expect(turbo.globalEnv ?? []).not.toContain('CARGO_TARGET_DIR');
  });

  it('allows automatic Preview deployment only from dev', () => {
    for (const config of vercelConfigs) {
      const rules = config.git?.deploymentEnabled ?? {};

      expect(rules.dev).toBe(true);
      expect(rules.main).toBe(false);
      expect(rules['**']).toBe(false);
      expect(
        Object.entries(rules)
          .filter(([branch]) => branch !== 'dev')
          .every(([, enabled]) => enabled === false),
      ).toBe(true);
    }
  });

  it('runs native lint smoke only at the end of the local push gate', () => {
    // Each Verification test task runs only its own Vitest project.
    for (const task of ['test:unit', ...verificationTestTasks, 'test:smoke:native-lint']) {
      expect(verificationPackage.scripts?.[task], task)
        .toBe(`vitest run --config vitest.config.ts --project ${task.slice('test:'.length)}`);
    }
    expect(rootPackage.scripts?.['test:smoke:native-lint'])
      .toBe('turbo run test:smoke:native-lint --filter=@daoyuan/verification --concurrency=1 --output-logs=new-only');
    expect(rootPackage.scripts?.['verify:local']?.split(' && ').at(-1))
      .toBe('pnpm test:smoke:native-lint');
    for (const command of ['check', 'check:static', 'check:test', 'check:affected', 'check:related', 'test']) {
      expect(rootPackage.scripts?.[command], command).not.toContain('test:smoke:native-lint');
    }
  });

  it('keeps the local release gate comprehensive and side-effect free', () => {
    const verify = rootPackage.scripts?.['verify:local'] ?? '';
    const audit = rootPackage.scripts?.['audit:prod'] ?? '';

    for (const required of [
      'pnpm audit:prod',
      'pnpm check',
      'verify:resolver-wasm',
      'pnpm build',
      'test:e2e:workshop-cloudflare-preview',
      'pnpm test:e2e:capabilities',
      'pnpm test:e2e:workshop-composition',
      'pnpm test:e2e:tavern-transport',
      'pnpm test:e2e:character-creator',
    ]) {
      expect(verify).toContain(required);
    }
    expect(rootPackage.scripts?.['test:e2e:tavern-transport'])
      .toBe('turbo run test:e2e:transport --filter=@daoyuan/tavern-runtime --output-logs=new-only');
    expect(rootPackage.scripts?.['test:e2e:character-creator'])
      .toBe('turbo run test:character-creator-artifact --filter=@daoyuan/scripts --output-logs=new-only');
    // One Turbo run replays the cached stages together; isolated browser and database suites overlap.
    expect(verify.split(/\s+/u)).toEqual(expect.arrayContaining([
      'test:auth-cookie-flow',
      'test:auth-dpop-flow',
      'test:workshop-runtime',
      'db:check',
      'db:verify-rebaseline',
      'db:verify-current-lineage',
      '--concurrency=4',
    ]));
    expect(audit).toContain('--prod');
    expect(audit).toContain('--audit-level high');
    expect(verify).not.toMatch(/publish|release:script|db:migrate/u);
    expect(verify).not.toContain('pnpm build:vercel');
  });

  it('keeps one slow test under load from failing the whole gate', () => {
    // Eight parallel Vitest runs at their default of one worker per core but
    // one oversubscribed the machine until 30 s tests timed out.
    // `pnpm test` is the gate's test stage itself, so both start the same
    // suites under one cap. Vitest applies the variable after resolving each
    // configuration, so it caps heavy and ordinary pools alike.
    expect(rootPackage.scripts?.test).toBe('pnpm -s check:test');
    expect(rootPackage.scripts).not.toHaveProperty('pretest');
    expect(rootPackage.scripts?.['precheck:test']).toBe('pnpm verify:runtime');
    const [budget] = rootPackage.scripts?.['check:test']?.split(' turbo run ') ?? [];
    expect(budget).toBe(`VITEST_MAX_WORKERS=$(node tooling/verification/vitest-workers.ts) ${pathInventoryVariable}=$(${pathInventoryCommand})`);
    // The cap the script exports to Turbo, resolved by its own shell and runtime.
    const exported = (override: string | undefined) => execFileSync('sh', [
      '-c', `${budget} node -e 'process.stdout.write(process.env.VITEST_MAX_WORKERS)'`,
    ], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH}`, VITEST_MAX_WORKERS: override },
    });
    const third = String(Math.max(2, Math.round(availableParallelism() / 3)));
    expect(exported(undefined)).toBe(third);
    expect(exported('')).toBe(third);
    expect(exported('1')).toBe('1');
    expect(gateVitestMaxWorkers({})).toBe(third);
    expect([2, 4, 9, 18].map((cores) => gateVitestMaxWorkers({}, cores))).toEqual(['2', '2', '3', '6']);
    expect(gateVitestMaxWorkers({ VITEST_MAX_WORKERS: '1' }, 18)).toBe('1');
    expect(turbo.globalPassThroughEnv).toEqual(expect.arrayContaining(['VITEST_MAX_WORKERS', 'DAOYUAN_BROWSER_RETRIES']));
  });

  it('keys the path-list suites on the paths that exist, not on what the files say', () => {
    // The gate exports the digest of this checkout's paths to Turbo.
    const exported = execFileSync('sh', [
      '-c', `${pathInventoryVariable}=$(${pathInventoryCommand}); printf %s "$${pathInventoryVariable}"`,
    ], { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH}` } });
    expect(exported).toBe(pathInventory(root));
    // A different path list misses only the suites that read it.
    const targets = ['test:repo-tasks', 'test:repo-docs', 'test:repo-sources', 'test:repo-references', '--filter=@daoyuan/verification'];
    const before = taskHashes(targets, { [pathInventoryVariable]: 'before' });
    const after = taskHashes(targets, { [pathInventoryVariable]: 'after' });
    for (const task of ['test:repo-tasks', 'test:repo-docs']) {
      expect(after.get(`@daoyuan/verification#${task}`), task).not.toBe(before.get(`@daoyuan/verification#${task}`));
    }
    for (const task of ['test:repo-sources', 'test:repo-references']) {
      expect(after.get(`@daoyuan/verification#${task}`), task).toBe(before.get(`@daoyuan/verification#${task}`));
    }
  });

  it('typechecks every test file of a workspace', () => {
    // A test config that inherits an `exclude` can match no test and still pass.
    const files = listRepositoryFiles(root);
    const unchecked = files.filter((file) => /^(?:e2e|(?:apps|packages|tooling)\/[^/]+)\/package\.json$/u.test(file))
      .map((file) => dirname(file))
      .flatMap((workspace) => {
        const checked = typecheckedFiles(workspace);
        return files.filter((file) => file.startsWith(`${workspace}/`) && /\.(?:test|spec)\.tsx?$/u.test(file)
          && !checked.has(resolve(root, file)));
      });
    expect(unchecked).toEqual([]);
  });

  it('keeps apps sharing cloudflare-runtime.d.ts aligned on compatibility date and flags', () => {
    const runtimeHeader = readFileSync(
      resolve(root, 'packages/config/tsconfig/cloudflare-runtime.d.ts'),
      'utf8',
    ).split('\n', 4).join('\n');
    const headerMatch = runtimeHeader.match(
      /^\/\/ Runtime types generated with workerd@[^\s]+ (\d{4}-\d{2}-\d{2})(.*)$/mu,
    );
    const expectedDate = headerMatch![1]!;
    const expectedFlags = headerMatch![2]!.trim().split(/\s+/u).filter(Boolean).sort();

    for (const appName of ['wiki', 'workshop', 'check-ip'] as const) {
      const tsconfigText = readFileSync(
        resolve(root, `apps/${appName}/tsconfig.cloudflare.json`),
        'utf8',
      );
      if (!tsconfigText.includes('cloudflare-runtime.d.ts')) continue;
      const wranglerText = readFileSync(resolve(root, `apps/${appName}/wrangler.jsonc`), 'utf8');
      const dateMatch = wranglerText.match(/"compatibility_date"\s*:\s*"(\d{4}-\d{2}-\d{2})"/u);
      const flagsMatch = wranglerText.match(/"compatibility_flags"\s*:\s*\[([^\]]*)\]/u);
      expect(dateMatch?.[1], `${appName} compatibility_date`).toBe(expectedDate);
      const appFlags = Array.from(flagsMatch?.[1]?.matchAll(/"([^"]+)"/gu) ?? [], (m) => m[1]).sort();
      expect(appFlags, `${appName} compatibility_flags`).toEqual(expectedFlags);
    }
  });
});
