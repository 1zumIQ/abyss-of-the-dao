import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { changedPathsSince } from '../change-surface/git.ts';
import {
  affectedBase,
  affectedFilters,
  outsideWorkspaces,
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
    inputs: Object.fromEntries(inputs.map((input) => [input, 'hash'])),
    resolvedTaskDefinition: { inputs: declared },
  };
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('affected gate base', () => {
  it('is the merge base with the local dev-cf when it exists', () => {
    const { root, localFork } = repository();
    expect(affectedBase({ root })).toBe(localFork);
    expect(affectedFilters(localFork)).toEqual([`--filter=...[${localFork}]`, '--filter=@daoyuan/verification']);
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
  const workspaces = ['apps/wiki', 'packages/schema', 'tooling/verification'];

  it('runs every workspace when a changed file lies outside all of them', () => {
    expect(outsideWorkspaces(['packages/schema/src/text.ts', '.oxlintrc.json'], workspaces))
      .toBe('.oxlintrc.json lies outside every workspace');
    expect(outsideWorkspaces(['docs/architecture/project-structure.md'], workspaces))
      .toBe('docs/architecture/project-structure.md lies outside every workspace');
    expect(outsideWorkspaces(['packages/schema/src/text.ts'], workspaces)).toBeNull();
    // A sibling directory with a shared prefix is not inside the workspace.
    expect(outsideWorkspaces(['apps/wiki-legacy/page.ts'], workspaces)).not.toBeNull();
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
