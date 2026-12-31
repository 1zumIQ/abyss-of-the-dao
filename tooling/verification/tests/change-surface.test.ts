import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyFile } from '../change-surface/classify';
import {
  changedFilesBetween,
  changedPathsSince,
  commitsBroughtIn,
  commitsInRange,
  commitsInWindow,
  firstParentMerges,
  listFiles,
  readFiles,
  verificationCheckout,
} from '../change-surface/git';
import {
  buildWorkspaceGraph,
  invalidationOf,
  parseGraphEdits,
  transitiveDependentCounts,
  type GraphEdits,
} from '../change-surface/invalidation';
import { renderReplay, summarizeReplay, type MergedChange } from '../change-surface/replay';
import {
  renderChangeSurface,
  renderHotspots,
  summarizeChange,
  summarizeHotspots,
} from '../change-surface/report';
import type { SourceArea } from '../module-boundaries/import-policy';
import { workspaceDirsAmong } from '../module-boundaries/workspaces';

const areas: SourceArea[] = [
  { id: 'workshop.shell.ui', sourceRoot: 'apps/workshop/src/modules/shell/ui', runtimeKind: 'client' },
  { id: 'workshop.observability', sourceRoot: 'apps/workshop/src/platform/observability', runtimeKind: 'browser-safe' },
  { id: 'platform.observability.client', sourceRoot: 'apps/wiki/src/platform/observability', runtimeKind: 'client' },
  { id: 'ui.diagnostics', sourceRoot: 'packages/ui/src/components/diagnostics.tsx', runtimeKind: 'client' },
];

describe('change surface classification', () => {
  it.each([
    ['apps/workshop/src/modules/shell/ui/RouteError.tsx', 'production', 'workshop.shell.ui'],
    ['apps/wiki/src/app/composition/WikiRouteError.tsx', 'production', 'apps/wiki/src/app'],
    ['packages/database/migrations/workshop/20260813170247_baseline.sql', 'production', 'packages/database'],
    ['apps/workshop/src/app/global-error.test.tsx', 'test', undefined],
    ['packages/config/testing/vitest-setup.ts', 'test', undefined],
    ['apps/wiki/tooling/testing/browser-fixtures/error-pages/route-failure-stub.ts', 'fixture', undefined],
    ['apps/workshop/src/modules/review/__fixtures__/review.json', 'fixture', undefined],
    ['tooling/dev/error-pages-preview.ts', 'tooling', undefined],
    ['tooling/dev/error-pages/README.md', 'docs', undefined],
    ['docs/architecture/project-structure.md', 'docs', undefined],
    ['packages/notifications/vitest.config.ts', 'configuration', undefined],
    ['apps/workshop/vitest.workers.config.ts', 'configuration', undefined],
    ['apps/workshop/wrangler.jsonc', 'configuration', undefined],
    ['packages/config/tsconfig/cloudflare-runtime.d.ts', 'configuration', undefined],
    ['.github/workflows/check.yml', 'configuration', undefined],
    ['tooling/verification/module-boundaries/config.ts', 'registration', undefined],
    ['apps/workshop/module-boundaries.ts', 'registration', undefined],
    ['packages/ui/module-boundaries.ts', 'registration', undefined],
    ['tooling/verification/module-boundaries/workspaces.ts', 'tooling', undefined],
    ['pnpm-lock.yaml', 'lockfile', undefined],
    ['packages/data/data/catalog/character-overrides.json', 'data', undefined],
  ])('classifies %s as %s', (file, category, area) => {
    const classified = classifyFile({ path: file }, areas);
    expect([classified.category, classified.area]).toEqual([category, area]);
  });

  it('counts a package manifest as registration only when its entry maps changed', () => {
    expect(classifyFile({ path: 'packages/ui/package.json', entryMapChanged: true }, areas).category)
      .toBe('registration');
    expect(classifyFile({ path: 'packages/ui/package.json' }, areas).category).toBe('configuration');
  });
});

describe('change surface report', () => {
  it('groups production files by area and names the main area', () => {
    const surface = summarizeChange([
      { path: 'apps/workshop/src/modules/shell/ui/RouteError.tsx' },
      { path: 'apps/workshop/src/modules/shell/ui/FailureDetails.tsx' },
      { path: 'apps/wiki/src/platform/observability/client-failure.ts' },
      { path: 'apps/workshop/src/app/global-error.test.tsx' },
      { path: 'packages/ui/package.json', entryMapChanged: true },
      { path: 'tooling/verification/module-boundaries/config.ts' },
    ], areas);

    expect(surface.mainArea).toBe('workshop.shell.ui');
    expect(surface.workspaces).toEqual(['apps/wiki', 'apps/workshop']);
    expect(surface.counts).toEqual(expect.objectContaining({ production: 3, test: 1, registration: 2 }));
    expect(surface.areas.map(({ area, files }) => [area, files.length])).toEqual([
      ['workshop.shell.ui', 2],
      ['platform.observability.client', 1],
    ]);

    const rendered = renderChangeSurface(surface, 'base..head');
    expect(rendered).toContain('Main area: `workshop.shell.ui`');
    expect(rendered).toContain('### Shared registration files');
    expect(rendered).toContain('- packages/ui/package.json');
  });

  it('ranks hotspots and reports area pairs above the threshold', () => {
    const wiki = 'apps/wiki/src/platform/observability/client-failure.ts';
    const workshop = 'apps/workshop/src/platform/observability/browser-reporter.ts';
    const registry = 'tooling/verification/module-boundaries/config.ts';
    const report = summarizeHotspots([
      { sha: 'a', files: [{ path: wiki }, { path: workshop }, { path: registry }] },
      { sha: 'b', files: [{ path: wiki }, { path: workshop }] },
      { sha: 'c', files: [{ path: workshop }, { path: registry }] },
      { sha: 'd', files: [{ path: 'docs/architecture/project-structure.md' }] },
    ], areas, { minPairCommits: 1 });

    expect(report.commitCount).toBe(4);
    expect(report.files.slice(0, 3).map(({ path: file, commits }) => [file, commits])).toEqual([
      [workshop, 3],
      [wiki, 2],
      [registry, 2],
    ]);
    expect(report.sharedFiles.map(({ path: file }) => file)).toEqual([registry]);
    expect(report.areas.map(({ area, commits }) => [area, commits])).toEqual([
      ['workshop.observability', 3],
      ['platform.observability.client', 2],
    ]);
    expect(report.pairs).toEqual([expect.objectContaining({
      commits: 2,
      left: expect.objectContaining({ area: 'platform.observability.client' }),
      right: expect.objectContaining({ area: 'workshop.observability' }),
    })]);

    expect(summarizeHotspots([
      { sha: 'a', files: [{ path: wiki }, { path: workshop }] },
    ], areas, { minPairCommits: 1 }).pairs).toEqual([]);

    const rendered = renderHotspots(report, { title: 'window', top: 5, minPairCommits: 1 });
    expect(rendered).toContain(`| ${workshop} | Production | 3 | 75% |`);
    expect(rendered).toContain('| `platform.observability.client` | `workshop.observability` | 2 | 100% | 67% |');
  });
});

describe('change surface commits', () => {
  const shell = 'apps/workshop/src/modules/shell/ui/RouteError.tsx';
  const details = 'apps/workshop/src/modules/shell/ui/FailureDetails.tsx';
  const wiki = 'apps/wiki/src/platform/observability/client-failure.ts';
  const sha = (letter: string) => letter.repeat(40);
  const surface = summarizeChange([{ path: shell }, { path: details }, { path: wiki }], areas, { commits: [
    { sha: sha('a'), parents: [sha('0')], subject: 'feat(workshop): add route error', files: [{ path: shell }] },
    { sha: sha('b'), parents: [sha('a')], subject: 'fix(workshop): explain details', files: [{ path: shell }, { path: details }] },
    { sha: sha('c'), parents: [sha('b')], subject: 'feat(wiki): report failures', files: [{ path: wiki }, { path: 'docs/a.md' }] },
    { sha: sha('d'), parents: [sha('c'), sha('e')], subject: 'Merge branch | topic', files: [], broughtIn: 2 },
    { sha: sha('f'), parents: [sha('d'), sha('0')], subject: 'Merge branch dev-cf', files: [], broughtIn: 0 },
  ] });

  it('reports each commit\'s own surface', () => {
    expect(surface.commits.map(({ sha: commitSha, files, productionFiles, areas: commitAreas, broughtIn }) => (
      [commitSha[0], files, productionFiles, commitAreas, broughtIn]
    ))).toEqual([
      ['a', 1, 1, ['workshop.shell.ui'], undefined],
      ['b', 2, 2, ['workshop.shell.ui'], undefined],
      ['c', 2, 1, ['platform.observability.client'], undefined],
      ['d', 0, 0, [], 2],
      ['f', 0, 0, [], 0],
    ]);
    expect(surface.independentGroups.map((group) => group.map(({ sha: commitSha }) => commitSha[0])))
      .toEqual([['a', 'b'], ['c']]);
  });

  it('flags integration merges and commits that share no production area', () => {
    const rendered = renderChangeSurface(surface, 'base..head');
    expect(rendered).toContain('**Integration merge.** 1 merge brings in 2 commits');
    expect(rendered).toContain('**Possibly bundled.** The commits form 2 groups that share no production area');
    expect(rendered).toContain('| `aaaaaaaaa` | 1 | 1 | 1 | 1 | feat(workshop): add route error |');
    expect(rendered).toContain('Merge branch \\| topic (brings 2 commits)');
    expect(rendered).toContain('Merge branch dev-cf (syncs with the base)');
  });
});

/**
 * apps/wiki ─dev→ packages/domain ─→ packages/schema ←optional─ tooling/cli
 *    └─peer→ packages/ui
 */
const manifests = {
  'apps/wiki': { name: '@t/wiki', devDependencies: { '@t/domain': 'workspace:*' }, peerDependencies: { '@t/ui': 'workspace:*' } },
  'packages/domain': { name: '@t/domain', dependencies: { '@t/schema': 'workspace:*', zod: '^4' } },
  'packages/schema': { name: '@t/schema' },
  'packages/ui': { name: '@t/ui' },
  'tooling/cli': { name: '@t/cli', optionalDependencies: { '@t/schema': 'workspace:*' } },
};
/** The root `transit` inputs in the repository's form, before stylesheets left them. */
const rootInputs = ['$TURBO_DEFAULT$', '!**/README.md', '!module-boundaries.ts', '!**/*.test.*', '!**/*.spec.*', '!tests/**', '!turbo.json'];
const withoutStylesheets = [...rootInputs, '!src/**/*.css'];
const transitConfig = (inputs: readonly string[]) => JSON.stringify({ tasks: { transit: { dependsOn: ['^transit'], inputs } } });
/** Schema extends the root's inputs, as Config does; Domain replaces them. */
const turboConfigs: Readonly<Record<string, string>> = {
  'packages/schema': transitConfig(['$TURBO_EXTENDS$', '!testing/{browser-fixture,playwright}.ts']),
  'packages/domain': transitConfig(['src/**', '!**/*.test.*']),
};
const treeFiles = [
  'apps/wiki/src/page.test.tsx',
  'apps/wiki/src/page.spec.ts',
  'apps/wiki/tests/route.test.mjs',
  'apps/wiki/src/page.tsx',
  'packages/domain/src/rule.test.ts',
  'packages/schema/src/codec.test.ts',
  'packages/schema/src/codec.ts',
  'packages/ui/src/button.css',
  'tooling/cli/src/app/manifest.test.ts',
  'tooling/cli/src/app/define.test.ts',
  'docs/guide.test.md',
];
const graphOf = (
  edits?: GraphEdits,
  { root = rootInputs, workspaceTurbo = turboConfigs }: { root?: readonly string[]; workspaceTurbo?: Readonly<Record<string, string>> } = {},
) => buildWorkspaceGraph({
  rootTurbo: transitConfig(root),
  workspaces: Object.entries(manifests).map(([dir, manifest]) => ({
    dir,
    manifest: JSON.stringify(manifest),
    turbo: workspaceTurbo[dir] ?? null,
  })),
  files: treeFiles,
}, edits);
const edited = (json: unknown) => parseGraphEdits(JSON.stringify(json), 'edits.json');

describe('change surface invalidation', () => {
  it('follows every dependency kind between workspaces and weighs each by its test files', () => {
    const graph = graphOf();
    expect(graph.workspaces).toEqual(['apps/wiki', 'packages/domain', 'packages/schema', 'packages/ui', 'tooling/cli']);
    expect(Object.fromEntries([...graph.dependencies].map(([dir, required]) => [dir, [...required].sort()]))).toEqual({
      'apps/wiki': ['packages/domain', 'packages/ui'],
      'packages/domain': ['packages/schema'],
      'packages/schema': [],
      'packages/ui': [],
      'tooling/cli': ['packages/schema'],
    });
    expect(Object.fromEntries(graph.testWeights)).toEqual({
      'apps/wiki': 3,
      'packages/domain': 1,
      'packages/schema': 1,
      'packages/ui': 1,
      'tooling/cli': 2,
    });
    expect(Object.fromEntries(transitiveDependentCounts(graph))).toEqual({
      'apps/wiki': 0,
      'packages/domain': 1,
      'packages/schema': 3,
      'packages/ui': 1,
      'tooling/cli': 0,
    });
  });

  it('invalidates the changed workspaces and their transitive dependents', () => {
    const invalidation = invalidationOf(graphOf(), [
      { path: 'packages/schema/src/codec.ts' },
      { path: 'pnpm-lock.yaml' },
    ]);
    expect(invalidation.changed).toEqual(['packages/schema']);
    expect(invalidation.transitChanged).toEqual(['packages/schema']);
    expect(invalidation.invalidated.map(({ workspace }) => workspace).sort())
      .toEqual(['apps/wiki', 'packages/domain', 'packages/schema', 'tooling/cli']);
    expect(invalidation.weight).toBe(7);
    expect(invalidation.workspaceCount).toBe(5);
    expect(invalidation.unattributedFiles).toBe(1);
  });

  it('counts both owners of a renamed file', () => {
    const moved = invalidationOf(graphOf(), [{ path: 'packages/domain/src/codec.ts', previousPath: 'packages/ui/src/codec.ts' }]);
    expect(moved.changed).toEqual(['packages/domain', 'packages/ui']);
    expect(moved.invalidated.map(({ workspace }) => workspace).sort()).toEqual(['apps/wiki', 'packages/domain', 'packages/ui']);
  });

  // Each expectation matches Turbo: a scratch edit to the repository file in
  // the comment changed the dependents' `typecheck` hashes in
  // `turbo run typecheck --dry=json` exactly when it is true here.
  it.each([
    ['packages/schema/src/codec.ts', true], // packages/schema/src/text.ts
    ['packages/schema/src/codec.test.ts', false], // packages/schema/src/text.test.ts
    ['packages/schema/data/cards/README.md', false], // packages/data/data/cards/README.md
    ['packages/schema/module-boundaries.ts', false], // packages/ui/module-boundaries.ts
    ['packages/schema/turbo.json', false], // packages/ui/turbo.json
    ['packages/schema/testing/vitest-setup.ts', true], // packages/config/testing/vitest-setup.ts
    ['packages/schema/testing/browser-fixture.ts', false], // packages/config/testing/text-contrast.ts
    ['packages/schema/testing/playwright.ts', false],
    ['packages/schema/src/.cache/codec.test.ts', false], // an untracked packages/schema/src/.probe-dir/x.test.ts
    ['packages/schema/src/module-boundaries.ts', true],
    ['packages/schema/tests/codec.ts', false],
    ['packages/schema/src/tests/codec.ts', true],
  ])('reaches the dependents for %s: %s', (file, reaches) => {
    const invalidation = invalidationOf(graphOf(), [{ path: file }]);
    expect(invalidation.changed).toEqual(['packages/schema']);
    expect(invalidation.transitChanged).toEqual(reaches ? ['packages/schema'] : []);
    expect(invalidation.invalidated).toHaveLength(reaches ? 4 : 1);
  });

  it.each([
    ['packages/schema/src/theme.css', false], // packages/ui/src/styles/tokens.css
    ['packages/schema/src/.theme/dark.css', false],
    ['packages/schema/styles/theme.css', true],
  ])('reaches the dependents for %s, once stylesheets leave the inputs: %s', (file, reaches) => {
    expect(invalidationOf(graphOf(), [{ path: file }]).invalidated).toHaveLength(4);
    expect(invalidationOf(graphOf(undefined, { root: withoutStylesheets }), [{ path: file }]).invalidated)
      .toHaveLength(reaches ? 4 : 1);
  });

  it('replaces the root inputs with a workspace\'s own list unless it extends them', () => {
    const reached = (file: string) => invalidationOf(graphOf(), [{ path: file }]).invalidated.map(({ workspace }) => workspace).sort();
    expect(reached('packages/domain/src/rule.ts')).toEqual(['apps/wiki', 'packages/domain']);
    expect(reached('packages/domain/src/rule.test.ts')).toEqual(['packages/domain']);
    expect(reached('packages/domain/package.json')).toEqual(['packages/domain']);
    expect(reached('packages/domain/README.md')).toEqual(['packages/domain']);
    expect(reached('packages/ui/package.json')).toEqual(['apps/wiki', 'packages/ui']);
  });

  it('propagates a renamed root input through its consumer without changing file ownership', () => {
    const graph = graphOf(undefined, { workspaceTurbo: {
      ...turboConfigs,
      'packages/ui': transitConfig(['$TURBO_EXTENDS$', '$TURBO_ROOT$/packages/domain/{config,ports}.ts']),
    } });
    const result = invalidationOf(graph, [{ previousPath: 'packages/domain/ports.ts', path: 'packages/domain/old.ts' }]);
    expect(result.changed).toEqual(['packages/domain']);
    expect(result.transitChanged).toEqual(['packages/ui']);
    expect(result.invalidated.map(({ workspace }) => workspace).sort()).toEqual(['apps/wiki', 'packages/domain', 'packages/ui']);
  });

  it('reports root inputs outside any workspace and respects root exclusions', () => {
    const graph = graphOf(undefined, { workspaceTurbo: {
      ...turboConfigs,
      'packages/ui': transitConfig(['$TURBO_ROOT$/config/**', '!$TURBO_ROOT$/config/private/**']),
    } });
    const surface = summarizeChange([{ path: 'config/shared.ts' }], areas, { graph });
    expect(surface.invalidation).toMatchObject({ changed: [], transitChanged: ['packages/ui'], unattributedFiles: 0 });
    expect(renderChangeSurface(surface, 'base..head')).toContain('in 2 of 5 workspaces');
    expect(invalidationOf(graph, [{ path: 'config/private/key.ts' }]).invalidated).toEqual([]);
    expect(invalidationOf(graph, [{ path: 'packages/domain/config/shared.ts' }]).transitChanged).toEqual([]);
  });

  it('rejects transit inputs that are not a list of strings', () => {
    expect(() => graphOf(undefined, { workspaceTurbo: { 'packages/ui': JSON.stringify({ tasks: { transit: { inputs: 'src/**' } } }) } }))
      .toThrow('packages/ui/turbo.json: tasks.transit.inputs must be a list of strings.');
  });

  it('applies edits that create workspaces, move edges and relocate historical paths', () => {
    const graph = graphOf(edited({
      create: ['tooling/manifest'],
      remove: { 'apps/wiki': ['packages/domain'] },
      add: { 'apps/wiki': ['tooling/manifest'], 'tooling/manifest': ['packages/schema'] },
      relocate: { 'tooling/cli/src/app/**': 'tooling/manifest' },
    }));
    expect(graph.workspaces).toContain('tooling/manifest');
    expect(graph.testWeights.get('tooling/manifest')).toBe(2);
    expect(graph.testWeights.get('tooling/cli')).toBe(1);
    expect(invalidationOf(graph, [{ path: 'tooling/cli/src/app/define.ts' }]).invalidated.map(({ workspace }) => workspace).sort())
      .toEqual(['apps/wiki', 'tooling/manifest']);
    expect(invalidationOf(graph, [{ path: 'tooling/cli/src/app/define.test.ts' }]).invalidated.map(({ workspace }) => workspace))
      .toEqual(['tooling/manifest']);
    expect(invalidationOf(graph, [{ path: 'packages/domain/src/rule.ts' }]).invalidated.map(({ workspace }) => workspace))
      .toEqual(['packages/domain']);

    const removed = graphOf(edited({ create: ['tooling/manifest'], add: { 'apps/wiki': ['tooling/manifest'] }, relocate: { 'tooling/old/**': 'tooling/manifest' } }));
    expect(invalidationOf(removed, [{ path: 'tooling/old/src/app/define.test.ts' }]).invalidated.map(({ workspace }) => workspace).sort())
      .toEqual(['apps/wiki', 'tooling/manifest']);
  });

  it.each([
    [{ create: ['packages/ui'] }, 'create: packages/ui is already a workspace.'],
    [{ remove: { 'apps/wiki': ['packages/schema'] } }, 'remove: apps/wiki does not depend on packages/schema.'],
    [{ add: { 'apps/wiki': ['packages/ui'] } }, 'add: apps/wiki already depends on packages/ui.'],
    [{ add: { 'apps/wiki': ['packages/missing'] } }, 'add: packages/missing is not a workspace.'],
    [{ relocate: { 'apps/wiki/src/**': 'packages/missing' } }, 'relocate: packages/missing is not a workspace.'],
  ])('rejects an edit that does not match the graph: %j', (edits, message) => {
    expect(() => graphOf(edited(edits))).toThrow(message);
  });

  it.each([
    [{ local: ['packages/*/src/**/*.css'] }, 'edits.json: unknown keys local; expected create, remove, add, relocate.'],
    [{ create: 'tooling/new' }, 'edits.json: create must be a list of strings.'],
    [{ add: { 'apps/wiki': 'packages/ui' } }, 'edits.json: add apps/wiki must be a list of strings.'],
    [{ relocate: { 'apps/wiki/**': ['packages/ui'] } }, 'edits.json: relocate apps/wiki/** must name a workspace.'],
  ])('rejects a malformed edits file: %j', (edits, message) => {
    expect(() => edited(edits)).toThrow(message);
  });

  it('finds workspaces among a tree\'s files as pnpm-workspace.yaml lists them', () => {
    const workspaceManifest = "packages:\n  - e2e\n  - 'apps/*'\n\ncatalog:\n  zod: ^4\n";
    expect(workspaceDirsAmong(workspaceManifest, [
      'package.json',
      'e2e/package.json',
      'apps/wiki/package.json',
      'apps/wiki/fixtures/package.json',
      'apps/workshop/src/page.tsx',
      'packages/ui/package.json',
    ])).toEqual(['apps/wiki', 'e2e']);
  });

  it('reports the invalidation in the change surface', () => {
    const surface = summarizeChange([
      { path: 'packages/schema/src/codec.ts' },
      { path: 'packages/ui/src/button.test.tsx' },
      { path: 'docs/guide.md' },
    ], areas, { graph: graphOf() });
    expect(surface.invalidation?.invalidated).toHaveLength(5);

    const rendered = renderChangeSurface(surface, 'base..head');
    expect(rendered).toContain('2 changed workspaces: `packages/schema`, `packages/ui`.');
    expect(rendered).toContain('`packages/ui` changes only files outside its `transit` inputs, such as tests, so its dependents do not rerun for it.');
    expect(rendered).toContain('in 5 of 5 workspaces, weighted 8 by test files');
    expect(rendered).toContain('`apps/wiki` (3)');
    expect(rendered).toContain('1 changed file outside every workspace is not counted.');
  });
});

describe('change surface replay', () => {
  const change = (letter: string, files: string[]): MergedChange => ({
    sha: letter.repeat(40),
    subject: `Merge pull request ${letter}`,
    files: files.map((file) => ({ path: file })),
  });
  const changes = [
    change('a', ['packages/schema/src/codec.ts', 'packages/schema/src/codec.test.ts']),
    change('b', ['apps/wiki/src/page.tsx']),
    change('c', ['packages/ui/src/button.css', 'tooling/cli/module-boundaries.ts']),
    change('d', ['docs/guide.md']),
  ];

  it('summarizes each pull request\'s surface and invalidation', () => {
    const summary = summarizeReplay(changes, graphOf(), areas);
    expect(summary.pullRequests).toBe(4);
    expect(summary.workspaceCount).toBe(5);
    // Sorted invalidations are 0, 1, 3, 4: the median is the value at rank 2 of 4.
    expect(summary.distributions.invalidated).toEqual({ median: 3, p75: 4, p90: 4 });
    expect(summary.distributions.weighted).toEqual({ median: 6, p75: 7, p90: 7 });
    expect(summary.distributions.registrationFiles).toEqual({ median: 0, p75: 1, p90: 1 });
    expect(summary.registering).toBe(1);
    expect(summary.wide).toEqual({ threshold: 3, pullRequests: 2 });
    expect(summary.totals).toEqual({ invalidated: 8, weighted: 16 });
    expect(summary.costs.slice(0, 3)).toEqual([
      { workspace: 'packages/schema', edits: 1, dependents: 3, product: 3 },
      { workspace: 'packages/ui', edits: 1, dependents: 1, product: 1 },
      { workspace: 'apps/wiki', edits: 1, dependents: 0, product: 0 },
    ]);
    // Its only change, module-boundaries.ts, is not a transit input.
    expect(summary.costs.find(({ workspace }) => workspace === 'tooling/cli')?.edits).toBe(0);
  });

  it('compares a baseline graph with an edited one', () => {
    const before = summarizeReplay(changes, graphOf(), areas);
    const after = summarizeReplay(changes, graphOf(undefined, { root: withoutStylesheets }), areas, {
      wideThreshold: before.wide.threshold,
    });
    expect(after.totals).toEqual({ invalidated: 7, weighted: 13 });

    const rendered = renderReplay('window', { graph: 'the working tree', summary: after }, {
      top: 5,
      baseline: { graph: 'the graph at HEAD', summary: before },
    });
    expect(rendered).toContain('Before: the graph at HEAD (5 workspaces). After: the working tree (5 workspaces).');
    expect(rendered).toContain('| Workspaces invalidated (of 5) | 3 → 2 | 4 | 4 |');
    expect(rendered).toContain('at least 3 workspaces (half of 5): 2 → 1 of 4 (−1, −50.0%).');
    expect(rendered).toContain('Invalidations in total: 8 → 7 workspaces (−1, −12.5%), 16 → 13 test-weighted (−3, −18.8%).');
    expect(rendered).toContain('| `packages/schema` | 1 | 3 | 3 |');
    expect(rendered).not.toContain('| `apps/wiki` |');
  });
});

describe('change surface history', () => {
  it('compares a PR merge with its actual first parent when the event base is stale', () => {
    usingRepository((repository, commit, git) => {
      const original = commit({ README: 'initial' }, '2026-07-01T12:00:00Z');
      git(['checkout', '-qb', 'feature']);
      const head = commit({ 'packages/ui/change.ts': 'feature' }, '2026-07-02T12:00:00Z');
      git(['checkout', '-q', 'main']);
      const base = commit({ 'packages/database/trunk.sql': 'base' }, '2026-07-03T12:00:00Z');
      const merge = git(['merge', '--no-edit', 'feature']);
      const event = { GITHUB_EVENT_NAME: 'pull_request', GITHUB_SHA: merge, PR_HEAD: head, PR_BASE: original };
      const checkout = verificationCheckout(repository, event);
      const tree = execFileSync('git', ['rev-parse', `${merge}^{tree}`], { cwd: repository.root, encoding: 'utf8' }).trim();
      expect(checkout).toEqual({ revision: merge, tree, base });
      expect(changedPathsSince(repository, checkout.base!)).toEqual(['packages/ui/change.ts']);
      expect(() => verificationCheckout(repository, { ...event, PR_HEAD: original })).toThrow();
      expect(() => verificationCheckout(repository, { ...event, GITHUB_SHA: head })).toThrow();
    });
  });

  it('reads changed files and detects entry map changes in package manifests', () => {
    usingRepository((repository, commit) => {
      const base = commit({
        'packages/ui/package.json': manifest({ './button': './src/button.tsx' }),
        'apps/wiki/package.json': manifest(undefined, '1.0.0'),
        'apps/wiki/src/app/page.tsx': 'export default 1;\n',
      }, '2026-07-01T12:00:00Z');
      const head = commit({
        'packages/ui/package.json': manifest({ './button': './src/button.tsx', './badge': './src/badge.tsx' }),
        'apps/wiki/package.json': manifest(undefined, '1.0.1'),
        'apps/wiki/src/app/page.tsx': 'export default 2;\n',
      }, '2026-07-02T12:00:00Z');

      expect(changedFilesBetween(repository, base, head)).toEqual([
        { path: 'apps/wiki/package.json' },
        { path: 'apps/wiki/src/app/page.tsx' },
        { path: 'packages/ui/package.json', entryMapChanged: true },
      ]);
      expect(commitsInWindow(repository, {
        ref: 'HEAD',
        since: '2026-07-02T00:00:00Z',
        until: '2026-07-03T00:00:00Z',
      })).toEqual([expect.objectContaining({
        sha: head,
        parents: [base],
        files: changedFilesBetween(repository, base, head),
      })]);
      expect(commitsInWindow(repository, {
        ref: 'HEAD',
        since: '2026-06-01T00:00:00Z',
        until: '2026-07-01T23:59:59Z',
      })).toEqual([expect.objectContaining({
        sha: base,
        parents: [],
        files: [
          { path: 'apps/wiki/package.json' },
          { path: 'apps/wiki/src/app/page.tsx' },
          { path: 'packages/ui/package.json', entryMapChanged: true },
        ],
      })]);
    });
  });

  it('records the previous path of a renamed file', () => {
    usingRepository((repository, commit, git) => {
      const base = commit({ 'packages/ui/src/codec.ts': 'export const codec = "a long enough body to detect";\n' }, '2026-07-01T12:00:00Z');
      fs.mkdirSync(path.join(repository.root, 'packages/domain/src'), { recursive: true });
      git(['mv', 'packages/ui/src/codec.ts', 'packages/domain/src/codec.ts']);
      const head = commit({ 'apps/wiki/src/page.tsx': '1\n' }, '2026-07-02T12:00:00Z');
      expect(changedFilesBetween(repository, base, head)).toEqual([
        { path: 'apps/wiki/src/page.tsx' },
        { path: 'packages/domain/src/codec.ts', previousPath: 'packages/ui/src/codec.ts' },
      ]);
    });
  });

  it('lists first-parent merges in a window and reads a tree at a revision or in the working tree', () => {
    usingRepository((repository, commit, git) => {
      commit({ 'pnpm-workspace.yaml': 'packages:\n  - apps/*\n', 'apps/wiki/package.json': '{}\n' }, '2026-07-01T12:00:00Z');
      git(['checkout', '--quiet', '-b', 'topic']);
      const topic = commit({ 'apps/wiki/src/page.test.ts': '1\n' }, '2026-07-02T12:00:00Z');
      git(['checkout', '--quiet', 'main']);
      const merge = git(['merge', '--quiet', '--no-ff', '--no-edit', 'topic'], '2026-07-03T12:00:00Z');

      expect(firstParentMerges(repository, { ref: 'main', since: '2026-07-03T00:00:00Z', until: '2026-07-04T00:00:00Z' }))
        .toEqual([{ sha: merge, parents: [expect.any(String), topic], subject: "Merge branch 'topic'" }]);
      expect(firstParentMerges(repository, { ref: 'main', since: '2026-07-04T00:00:00Z', until: '2026-07-05T00:00:00Z' }))
        .toEqual([]);

      fs.rmSync(path.join(repository.root, 'apps/wiki/src/page.test.ts'));
      fs.writeFileSync(path.join(repository.root, 'apps/wiki/draft.test.ts'), '1\n');
      expect(listFiles(repository, 'HEAD').sort())
        .toEqual(['apps/wiki/package.json', 'apps/wiki/src/page.test.ts', 'pnpm-workspace.yaml']);
      expect(listFiles(repository, null).sort())
        .toEqual(['apps/wiki/draft.test.ts', 'apps/wiki/package.json', 'pnpm-workspace.yaml']);
      expect(readFiles(repository, 'HEAD', ['apps/wiki/src/page.test.ts', 'apps/missing.ts'])).toEqual(['1\n', null]);
      expect(readFiles(repository, null, ['apps/wiki/draft.test.ts', 'apps/wiki/src/page.test.ts'])).toEqual(['1\n', null]);
    });
  });

  it('lists a range oldest first and counts the commits each merge brings in', () => {
    usingRepository((repository, commit, git) => {
      const base = commit({ 'apps/wiki/src/app/page.tsx': '1\n' }, '2026-07-01T12:00:00Z');
      git(['checkout', '--quiet', '-b', 'topic']);
      const topic = commit({ 'packages/ui/src/badge.tsx': '1\n' }, '2026-07-02T12:00:00Z');
      git(['checkout', '--quiet', 'main']);
      const trunk = commit({ 'apps/wiki/src/app/layout.tsx': '1\n' }, '2026-07-03T12:00:00Z');
      git(['checkout', '--quiet', '-b', 'feature', base]);
      const feature = commit({ 'apps/workshop/src/app/page.tsx': '1\n' }, '2026-07-04T12:00:00Z');
      const integration = git(['merge', '--quiet', '--no-ff', '--no-edit', 'topic'], '2026-07-05T12:00:00Z');
      const sync = git(['merge', '--quiet', '--no-ff', '--no-edit', 'main'], '2026-07-06T12:00:00Z');

      const commits = commitsInRange(repository, trunk, 'feature');
      expect(commits.map(({ sha, parents, files }) => [sha, parents, files.map(({ path: file }) => file)]))
        .toEqual([
          [topic, [base], ['packages/ui/src/badge.tsx']],
          [feature, [base], ['apps/workshop/src/app/page.tsx']],
          [integration, [feature, topic], []],
          [sync, [integration, trunk], []],
        ]);
      expect(commitsBroughtIn(repository, commits[2], trunk)).toBe(1);
      expect(commitsBroughtIn(repository, commits[3], trunk)).toBe(0);
    });
  });
});

function manifest(exports: Record<string, string> | undefined, version = '0.1.0'): string {
  return `${JSON.stringify({ name: 'fixture', version, ...(exports ? { exports } : {}) }, null, 2)}\n`;
}

function usingRepository(
  assertion: (
    repository: { root: string },
    commit: (files: Record<string, string>, date: string) => string,
    git: (args: string[], date?: string) => string,
  ) => void,
): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-change-surface-'));
  const run = (args: string[], env: NodeJS.ProcessEnv = {}) => execFileSync('git', args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).toString('utf8').trim();
  try {
    run(['init', '--quiet', '--initial-branch=main']);
    run(['config', 'user.email', 'fixture@example.invalid']);
    run(['config', 'user.name', 'Fixture']);
    run(['config', 'commit.gpgsign', 'false']);
    assertion({ root }, (files, date) => {
      for (const [file, contents] of Object.entries(files)) {
        const target = path.join(root, file);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, contents);
      }
      run(['add', '--all']);
      run(['commit', '--quiet', '--message', `change at ${date}`], {
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
      });
      return run(['rev-parse', 'HEAD']);
    }, (args, date) => {
      run(args, date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {});
      return run(['rev-parse', 'HEAD']);
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
