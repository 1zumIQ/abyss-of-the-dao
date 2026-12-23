import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import { changedPathsSince } from '../change-surface/git.ts';
import {
  affectedBase,
  affectedFilters,
  everyTaskInput,
  isRelatableFile,
  relatedPlan,
  relatedTestEnvironment,
  skippedInput,
  type DryRunTask,
} from '../check-affected.ts';

const script = fileURLToPath(new URL('../check-affected.ts', import.meta.url));
const directories: string[] = [];

/**
 * A repository on `main` with three commits. The local `dev-cf` forks from
 * the first and adds its own commit; `origin/dev-cf` points at the second.
 */
function repository() {
  const root = mkdtempSync(join(tmpdir(), 'daoyuan-check-affected-'));
  directories.push(root);
  const git = (...args: string[]) => execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const commit = (message: string) => {
    git('commit', '--quiet', '--allow-empty', '--message', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '--quiet', '--initial-branch=main');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'user.name', 'Fixture');
  git('config', 'commit.gpgsign', 'false');
  const localFork = commit('first');
  const remoteFork = commit('second');
  commit('third');
  git('checkout', '--quiet', '-b', 'dev-cf', localFork);
  commit('trunk');
  git('checkout', '--quiet', 'main');
  git('update-ref', 'refs/remotes/origin/dev-cf', remoteFork);
  return { root, git, commit, localFork, remoteFork };
}

function task(
  taskId: string,
  directory: string,
  inputs: readonly string[],
  dependencies: readonly string[] = [],
  declared: readonly string[] = [],
): DryRunTask {
  return {
    taskId,
    directory,
    command: 'run',
    dependencies,
    dependents: [],
    inputs: Object.fromEntries(inputs.map((input) => [input, 'hash'])),
    resolvedTaskDefinition: { inputs: declared },
  };
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('affected gate base', () => {
  it('is the newest trunk commit the branch contains when the local dev-cf trails origin/dev-cf', () => {
    const { root, remoteFork } = repository();
    expect(affectedBase({ root })).toBe(remoteFork);
    expect(affectedFilters(remoteFork)).toEqual([`--filter=...[${remoteFork}]`, '--filter=@daoyuan/verification']);
  });

  it('follows a local dev-cf that leads origin/dev-cf', () => {
    const { root, git, localFork, remoteFork } = repository();
    git('branch', '--quiet', '--force', 'dev-cf', remoteFork);
    git('update-ref', 'refs/remotes/origin/dev-cf', localFork);
    expect(affectedBase({ root })).toBe(remoteFork);
  });

  it('uses the local dev-cf alone when origin/dev-cf is missing', () => {
    const { root, git, localFork } = repository();
    git('update-ref', '-d', 'refs/remotes/origin/dev-cf');
    expect(affectedBase({ root })).toBe(localFork);
  });

  it('falls back to origin/dev-cf without a local dev-cf', () => {
    const { root, git, remoteFork } = repository();
    git('branch', '--quiet', '-D', 'dev-cf');
    expect(affectedBase({ root })).toBe(remoteFork);
  });

  it('fails the gate and names the missing trunk when neither exists', () => {
    const { root, git } = repository();
    git('branch', '--quiet', '-D', 'dev-cf');
    git('update-ref', '-d', 'refs/remotes/origin/dev-cf');
    const result = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), script], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('check:affected: Neither dev-cf nor origin/dev-cf exists');
  });

  it('compares the working tree, untracked and deleted files included, as Turbo does', () => {
    const { root, git, commit } = repository();
    for (const file of ['committed', 'staged', 'unstaged', 'deleted', 'renamed']) writeFileSync(join(root, file), `${file}\n`);
    git('add', 'committed', 'deleted', 'renamed', 'unstaged');
    commit('files');
    const base = git('rev-parse', 'HEAD');
    writeFileSync(join(root, 'committed'), 'changed\n');
    git('add', 'committed');
    commit('change');
    git('add', 'staged');
    writeFileSync(join(root, 'unstaged'), 'changed\n');
    git('rm', '--quiet', 'deleted');
    git('mv', 'renamed', 'moved');
    writeFileSync(join(root, 'untracked'), 'new\n');
    expect(changedPathsSince({ root }, base))
      .toEqual(['committed', 'deleted', 'moved', 'renamed', 'staged', 'unstaged', 'untracked']);
  });
}, 30_000);

describe('affected gate scope', () => {
  it('runs every workspace when a changed root file is in every task\'s cache key', () => {
    expect(everyTaskInput(['packages/schema/src/text.ts', 'pnpm-lock.yaml'], []))
      .toBe('pnpm-lock.yaml is in every task\'s cache key');
    expect(everyTaskInput(['.gitattributes'], ['.gitattributes'])).toBe('.gitattributes is in every task\'s cache key');
    // A workspace's own manifest reaches only its tasks and its dependents'.
    expect(everyTaskInput(['packages/schema/package.json', 'apps/wiki/turbo.json'], [])).toBeNull();
  });

  it('keeps the filter for a file outside the workspaces that no task hashes', () => {
    const tasks = [
      task('@daoyuan/wiki#lint', 'apps/wiki', ['src/page.ts', '../../.oxlintrc.json']),
      task('@daoyuan/verification#lint', 'tooling/verification', ['lint.mjs']),
    ];
    const selected = new Set(['@daoyuan/verification#lint']);
    expect(everyTaskInput(['docs/architecture/project-structure.md'], [])).toBeNull();
    expect(skippedInput(['docs/architecture/project-structure.md'], tasks, selected)).toBeNull();
    expect(skippedInput(['.oxlintrc.json'], tasks, selected))
      .toBe('.oxlintrc.json is in the cache key of @daoyuan/wiki#lint, which the filter skips');
  });

  it('runs every workspace when the filter skips a task whose root input changed', () => {
    const tasks = [
      task('@daoyuan/wiki#lint', 'apps/wiki', ['src/page.ts', '../../tooling/verification/lint.mjs']),
      task('@daoyuan/verification#lint', 'tooling/verification', ['lint.mjs']),
    ];
    expect(skippedInput(['tooling/verification/lint.mjs'], tasks, new Set(['@daoyuan/verification#lint'])))
      .toBe('tooling/verification/lint.mjs is in the cache key of @daoyuan/wiki#lint, which the filter skips');
  });

  // Turbo no longer lists a deleted file among a task's inputs; the glob that matched it remains.
  const cli = (inputs: readonly string[]) => task('@daoyuan/ops-cli#test:unit', 'tooling/daoyuan-ops-cli', inputs, [], [
    '../../apps/*/daoyuan.config.ts',
    '../../packages/config/testing/**',
    '!../../packages/config/testing/browser-fixture.ts',
  ]);

  it('runs every workspace when a deleted file matches a skipped task\'s input outside its workspace', () => {
    const tasks = [cli(['src/main.ts']), task('@daoyuan/wiki#test:unit', 'apps/wiki', ['src/page.ts'])];
    expect(skippedInput(['apps/wiki/daoyuan.config.ts'], tasks, new Set(['@daoyuan/wiki#test:unit'])))
      .toBe('apps/wiki/daoyuan.config.ts is in the cache key of @daoyuan/ops-cli#test:unit, which the filter skips');
  });

  it('keeps the filter when the deleted file is excluded from that input', () => {
    const tasks = [cli(['src/main.ts']), task('@daoyuan/config#test:unit', 'packages/config', ['testing/vitest-config.ts'])];
    expect(skippedInput(['packages/config/testing/browser-fixture.ts'], tasks, new Set(['@daoyuan/config#test:unit'])))
      .toBeNull();
  });

  it('follows the cache key through the tasks a skipped task depends on', () => {
    const tasks = [
      task('@daoyuan/card-data#test:unit', 'packages/card-data', ['src/index.test.ts'], ['@daoyuan/card-data#build']),
      { ...task('@daoyuan/card-data#build', 'packages/card-data', ['../../packages/schema/src/text.ts']), command: '<NONEXISTENT>' },
    ];
    expect(skippedInput(['packages/schema/src/text.ts'], tasks, new Set()))
      .toBe('packages/schema/src/text.ts is in the cache key of @daoyuan/card-data#test:unit, which the filter skips');
  });

  it('keeps the filter when every task that hashes a changed file is selected', () => {
    const tasks = [
      task('@daoyuan/schema#test:unit', 'packages/schema', ['src/text.ts'], ['@daoyuan/schema#transit']),
      { ...task('@daoyuan/schema#transit', 'packages/schema', ['src/text.ts']), command: '<NONEXISTENT>' },
      task('@daoyuan/wiki#test:unit', 'apps/wiki', ['src/page.ts']),
    ];
    expect(skippedInput(['packages/schema/src/text.ts'], tasks, new Set(['@daoyuan/schema#test:unit']))).toBeNull();
    // Scriptless tasks never run, so skipping one alone is harmless.
    expect(skippedInput(['packages/schema/src/text.ts'], tasks.slice(1), new Set())).toBeNull();
  });
});

describe('affected gate widening', () => {
  const file = fc.constantFrom(
    'apps/wiki/daoyuan.config.ts',
    'apps/wiki/src/page.ts',
    'packages/schema/src/text.ts',
    'packages/config/testing/browser-fixture.ts',
    'tooling/verification/lint.mjs',
    '.oxlintrc.json',
  );
  const files = fc.uniqueArray(file, { maxLength: 6 });
  const graph = [
    task('@daoyuan/wiki#lint', 'apps/wiki', ['src/page.ts', '../../tooling/verification/lint.mjs', '../../.oxlintrc.json']),
    task('@daoyuan/schema#test:unit', 'packages/schema', ['src/text.ts']),
    task('@daoyuan/ops-cli#test:unit', 'tooling/daoyuan-ops-cli', ['src/main.ts'], [], [
      '../../apps/*/daoyuan.config.ts',
      '../../packages/config/testing/**',
      '!../../packages/config/testing/browser-fixture.ts',
    ]),
    task('@daoyuan/verification#lint', 'tooling/verification', ['lint.mjs']),
  ];
  const selection = fc.subarray(graph.map(({ taskId }) => taskId)).map((ids) => new Set(ids));

  it('never narrows the gate when more files change or fewer tasks are selected', () => {
    fc.assert(fc.property(files, files, selection, selection, (changed, more, selected, alsoSelected) => {
      fc.pre(skippedInput(changed, graph, selected) !== null);
      expect(skippedInput([...new Set([...changed, ...more])], graph, selected)).not.toBeNull();
      expect(skippedInput(changed, graph, new Set([...selected].filter((id) => alsoSelected.has(id))))).not.toBeNull();
    }), { numRuns: 300, seed: 20261208 });
  });

  it('widens for a deleted file a skipped task\'s outside input names, unless an exclusion names it too', () => {
    fc.assert(fc.property(fc.stringMatching(/^[a-z]{1,8}$/u), selection, (app, selected) => {
      fc.pre(!selected.has('@daoyuan/ops-cli#test:unit'));
      // Turbo hashes neither file: both are deleted.
      expect(skippedInput([`apps/${app}/daoyuan.config.ts`], graph, selected))
        .toBe(`apps/${app}/daoyuan.config.ts is in the cache key of @daoyuan/ops-cli#test:unit, which the filter skips`);
      expect(skippedInput(['packages/config/testing/browser-fixture.ts'], graph, selected)).toBeNull();
    }), { numRuns: 100, seed: 20261208 });
  });
});

describe('related gate plan', () => {
  const suite = (name: string, directory: string, overrides: Partial<DryRunTask> = {}): DryRunTask => ({
    ...task(`@daoyuan/${name}#test:unit`, directory, []),
    package: `@daoyuan/${name}`,
    command: 'vitest run --config vitest.config.ts',
    dependents: [],
    ...overrides,
  });

  it('narrows a suite to related tests when only modules changed', () => {
    const plan = relatedPlan(['packages/schema/src/text.ts'], [
      suite('schema', 'packages/schema'),
      suite('wiki', 'apps/wiki', { command: 'vitest run --config vitest.config.ts --project unit' }),
    ]);
    expect(plan).toEqual({
      whole: [],
      related: [
        { taskId: '@daoyuan/schema#test:unit', directory: 'packages/schema', environment: {}, arguments: ['--config', 'vitest.config.ts'] },
        {
          taskId: '@daoyuan/wiki#test:unit',
          directory: 'apps/wiki',
          environment: {},
          arguments: ['--config', 'vitest.config.ts', '--project', 'unit'],
        },
      ],
      deferred: [],
    });
  });

  it('narrows a probe suite and keeps the worker budget its script assigns', () => {
    const probes = suite('registry', 'packages/registry', {
      taskId: '@daoyuan/registry#test:probes',
      command: 'VITEST_MAX_WORKERS=1 vitest run --config vitest.config.ts --project probes',
    });
    expect(relatedPlan(['packages/registry/src/index.ts'], [probes]).related).toEqual([{
      taskId: '@daoyuan/registry#test:probes',
      directory: 'packages/registry',
      environment: { VITEST_MAX_WORKERS: '1' },
      arguments: ['--config', 'vitest.config.ts', '--project', 'probes'],
    }]);
  });

  it.each([
    ['a fixture no module imports', 'packages/schema/fixtures/sample.sql'],
    ['its package manifest', 'packages/schema/package.json'],
    ['its Vitest configuration', 'packages/schema/vitest.config.ts'],
    ['a snapshot', 'packages/schema/src/__snapshots__/text.test.ts.snap'],
  ])('runs a suite whole when %s changed', (_, file) => {
    const plan = relatedPlan([file], [suite('schema', 'packages/schema'), suite('wiki', 'apps/wiki')]);
    expect(plan.whole).toEqual(['@daoyuan/schema#test:unit']);
    expect(plan.related.map(({ taskId }) => taskId)).toEqual(['@daoyuan/wiki#test:unit']);
  });

  it('runs a suite whole when a file its declared inputs name outside its workspace changed', () => {
    const cli = suite('ops-cli', 'tooling/daoyuan-ops-cli', {
      resolvedTaskDefinition: { inputs: ['../../apps/*/daoyuan.config.ts'] },
    });
    const plan = relatedPlan(['apps/wiki/src/routes.ts', 'apps/scripts/daoyuan.config.ts'], [cli, suite('wiki', 'apps/wiki')]);
    expect(plan.whole).toEqual(['@daoyuan/ops-cli#test:unit']);
    expect(plan.related.map(({ taskId }) => taskId)).toEqual(['@daoyuan/wiki#test:unit']);
  });

  it('lets Turbo run a task that is not a plain Vitest run, and the tasks a related suite depends on', () => {
    const plan = relatedPlan(['packages/data/src/index.ts'], [
      suite('data', 'packages/data', { dependencies: ['@daoyuan/data#build', '@daoyuan/data#transit'] }),
      { ...task('@daoyuan/data#build', 'packages/data', []), dependents: ['@daoyuan/data#test:unit'] },
      { ...task('@daoyuan/data#transit', 'packages/data', []), command: '<NONEXISTENT>', dependents: ['@daoyuan/data#test:unit'] },
      suite('previewer', 'packages/previewer', { taskId: '@daoyuan/previewer#test:resolver-wasm', command: 'cargo test' }),
    ]);
    expect(plan.whole).toEqual(['@daoyuan/data#build', '@daoyuan/previewer#test:resolver-wasm']);
    expect(plan.related.map(({ taskId }) => taskId)).toEqual(['@daoyuan/data#test:unit']);
  });

  it('runs the repository suites only when Verification itself changed', () => {
    const repository = suite('verification', 'tooling/verification', { taskId: '@daoyuan/verification#test:repo-tasks' });
    expect(relatedPlan(['packages/schema/src/text.ts'], [repository]))
      .toEqual({ whole: [], related: [], deferred: ['@daoyuan/verification#test:repo-tasks'] });
    expect(relatedPlan(['tooling/verification/check-affected.ts'], [repository]).whole)
      .toEqual(['@daoyuan/verification#test:repo-tasks']);
  });

  it('runs the documentation suite when a commit edits Markdown', () => {
    const documentation = suite('verification', 'tooling/verification', { taskId: '@daoyuan/verification#test:repo-docs' });
    const tasks = suite('verification', 'tooling/verification', { taskId: '@daoyuan/verification#test:repo-tasks' });

    const plan = relatedPlan(['docs/operations/maintenance.md'], [documentation, tasks]);

    expect(plan.whole).toEqual(['@daoyuan/verification#test:repo-docs']);
    expect(plan.deferred).toEqual(['@daoyuan/verification#test:repo-tasks']);
  });

  it('gives every runnable task the stage asked for exactly one of the three treatments', () => {
    const extension = fc.constantFrom('ts', 'tsx', 'json', 'css', 'sql', 'md', 'snap', 'config.ts');
    const names = ['schema', 'wiki', 'data', 'verification', 'previewer'] as const;
    const changed = fc.uniqueArray(fc.tuple(fc.constantFrom(...names), fc.stringMatching(/^[a-z]{1,6}$/u), extension)
      .map(([name, file, kind]) => `packages/${name}/src/${file}.${kind}`), { maxLength: 8 });
    const selected = fc.uniqueArray(fc.record({
      name: fc.constantFrom(...names),
      command: fc.constantFrom('vitest run', 'vitest run --config vitest.config.ts',
        'VITEST_MAX_WORKERS=1 vitest run --config vitest.config.ts --project probes', 'cargo test', '<NONEXISTENT>'),
    }), { selector: ({ name }) => name });
    fc.assert(fc.property(changed, selected, (files, suites) => {
      const tasks = suites.map(({ name, command }) => suite(name, `packages/${name}`, { command }));
      const plan = relatedPlan(files, tasks);
      const treated = [...plan.whole, ...plan.related.map(({ taskId }) => taskId), ...plan.deferred].sort();
      expect(treated).toEqual(tasks.filter(({ command }) => command !== '<NONEXISTENT>').map(({ taskId }) => taskId).sort());
      // Nothing the import graph cannot follow is ever left to a related run.
      for (const { directory } of plan.related) {
        expect(files.filter((file) => file.startsWith(`${directory}/`)).every(isRelatableFile)).toBe(true);
      }
    }), { numRuns: 300, seed: 20261208 });
  });
});

describe('related gate test environment', () => {
  it('keeps a test fixture repository out of the committing repository', () => {
    const committing = mkdtempSync(join(tmpdir(), 'related-committing-'));
    const fixture = mkdtempSync(join(tmpdir(), 'related-fixture-'));
    directories.push(committing, fixture);
    const clean = relatedTestEnvironment(process.env);
    for (const cwd of [committing, fixture]) execFileSync('git', ['init', '--quiet'], { cwd, env: clean });
    writeFileSync(join(fixture, 'fixture.txt'), 'fixture\n');
    // A commit hook exports the committing repository's index to every child.
    const hook = { ...process.env, GIT_INDEX_FILE: join(committing, '.git/index') };

    execFileSync('git', ['add', 'fixture.txt'], { cwd: fixture, env: relatedTestEnvironment(hook) });
    const staged = (cwd: string) => execFileSync('git', ['ls-files'], { cwd, encoding: 'utf8', env: clean }).trim();
    expect(staged(committing)).toBe('');
    expect(staged(fixture)).toBe('fixture.txt');
  });
});
