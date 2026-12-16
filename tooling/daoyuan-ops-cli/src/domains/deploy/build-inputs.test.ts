import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { runPromise } from '@daoyuan/effect-kit/run';

import { deriveWatchPaths, SHARED_BUILD_INPUTS, watchPathDrift } from './build-inputs';
import { watches } from './watch-paths';

const repositoryRoot = join(import.meta.dirname, '../../../../..');

/** The files of #1171, which lowered a Workshop storage quota and started a new Production Wiki version. */
const QUOTA_CHANGE = [
  'docs/architecture/workshop-authoring-editor.md',
  'docs/compose/spec/workshop-content-capacities.md',
  'docs/compose/spec/workshop-immediate-cleanup-rebaseline.md',
  'docs/compose/spec/workshop-regex-script-assets.md',
  'packages/domain/README.md',
  'packages/domain/src/assets/contracts.ts',
  'packages/editor/README.md',
];

describe('deriveWatchPaths', () => {
  let fixture: string | undefined;

  afterEach(async () => {
    if (fixture) await rm(fixture, { recursive: true, force: true });
    fixture = undefined;
  });

  async function repository(files: Readonly<Record<string, unknown>>) {
    fixture = await mkdtemp(join(tmpdir(), 'build-inputs-'));
    for (const [path, contents] of Object.entries(files)) {
      await mkdir(dirname(join(fixture, path)), { recursive: true });
      await writeFile(join(fixture, path), typeof contents === 'string' ? contents : JSON.stringify(contents));
    }
    return fixture;
  }

  it('watches the Worker, its workspace dependencies through every dependency field, and the shared inputs', async () => {
    const root = await repository({
      'pnpm-workspace.yaml': "packages:\n  - e2e\n  - apps/*\n  - 'packages/*'\n  - tooling/*\n\ncatalog:\n  zod: ^4.0.0\n",
      'apps/wiki/package.json': { name: '@daoyuan/wiki', dependencies: { '@daoyuan/content': 'workspace:*', zod: 'catalog:' }, devDependencies: { '@daoyuan/workers-builds': 'workspace:*' } },
      'apps/workshop/package.json': { name: '@daoyuan/workshop', dependencies: { '@daoyuan/domain': 'workspace:*' } },
      'packages/content/package.json': { name: '@daoyuan/content', peerDependencies: { '@daoyuan/schema': 'workspace:*' } },
      'packages/schema/package.json': { name: '@daoyuan/schema', optionalDependencies: { '@daoyuan/content': 'workspace:*' } },
      'packages/domain/package.json': { name: '@daoyuan/domain', dependencies: { '@daoyuan/content': 'workspace:*' } },
      'packages/no-manifest/README.md': '',
      'tooling/workers-builds/package.json': { name: '@daoyuan/workers-builds', dependencies: { '@daoyuan/cli': 'workspace:*' } },
      'tooling/cli/package.json': { name: '@daoyuan/cli' },
      'e2e/package.json': { name: '@daoyuan/e2e', dependencies: { '@daoyuan/wiki': 'workspace:*' } },
    });

    const wiki = await runPromise(deriveWatchPaths(root, 'apps/wiki'));
    expect(wiki).toEqual({
      includes: [
        ...SHARED_BUILD_INPUTS,
        'apps/wiki/*',
        'packages/content/*',
        'packages/schema/*',
        'tooling/workers-builds/*',
      ].sort(),
      excludes: [],
    });
    const workshop = await runPromise(deriveWatchPaths(root, 'apps/workshop'));
    for (const file of ['packages/domain/src/assets/contracts.ts', 'packages/schema/src/index.ts']) {
      expect([watches(wiki, file), watches(workshop, file)]).toEqual([file.startsWith('packages/schema/'), true]);
    }
    await expect(runPromise(deriveWatchPaths(root, 'apps/missing'))).rejects.toThrow('apps/missing');
  });

  it('keeps the Wiki unbuilt by the quota-only change of #1171 while the Workshop builds, and builds both for shared inputs', async () => {
    const [wiki, workshop] = await Promise.all(['apps/wiki', 'apps/workshop'].map((workspace) => runPromise(deriveWatchPaths(repositoryRoot, workspace))));
    expect(QUOTA_CHANGE.filter((file) => watches(wiki!, file))).toEqual([]);
    expect(watches(workshop!, 'packages/domain/src/assets/contracts.ts')).toBe(true);
    for (const file of ['pnpm-lock.yaml', 'patches/vinext.patch', 'packages/content/src/index.ts', 'tooling/workers-builds/src/artifact.ts']) {
      expect([watches(wiki!, file), watches(workshop!, file)]).toEqual([true, true]);
    }
  });
});

describe('watchPathDrift', () => {
  const expected = { includes: ['apps/wiki/*', 'package.json', 'packages/content/*', 'packages/data/*', 'tooling/workers-builds/*'], excludes: [] };

  it('compares coverage, not spelling: a broader include covers a derived one and is itself extra', () => {
    expect(watchPathDrift(expected, { includes: ['apps/wiki/*', 'packages/*', 'package.json'], excludes: [] })).toEqual({
      unwatched: ['tooling/workers-builds/*'],
      excluded: [],
      extra: ['packages/*'],
    });
    // A trigger without includes builds for every path.
    expect(watchPathDrift(expected, { includes: [], excludes: [] })).toEqual({ unwatched: [], excluded: [], extra: ['*'] });
  });

  it('reports excludes that drop paths of a derived input, even when every include matches', () => {
    const trigger = { includes: expected.includes, excludes: ['docs/*', 'packages/data/generated/*', '*.md', 'package.json'] };
    expect(watches(trigger, 'packages/data/generated/catalog/v53/index.json')).toBe(false);
    expect(watchPathDrift(expected, trigger)).toEqual({
      unwatched: [],
      excluded: ['*.md', 'package.json', 'packages/data/generated/*'],
      extra: [],
    });
  });
});
