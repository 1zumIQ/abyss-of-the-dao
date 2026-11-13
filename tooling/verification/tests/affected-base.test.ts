import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../affected-base.ts', import.meta.url));
const directories: string[] = [];

/**
 * A repository on `main` with three commits. The local `dev-cf` forks from
 * the first and adds its own commit; `origin/dev-cf` points at the second.
 */
function repository() {
  const root = mkdtempSync(join(tmpdir(), 'daoyuan-affected-base-'));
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
  return { root, git, localFork, remoteFork };
}

function affectedBase(root: string) {
  return spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), script], {
    cwd: root,
    encoding: 'utf8',
  });
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

// Each case starts the script through tsx in a child process.
describe('affected gate base', () => {
  it('prints the merge base with the local dev-cf when it exists', () => {
    const { root, localFork } = repository();
    const result = affectedBase(root);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe(`${localFork}\n`);
  });

  it('falls back to origin/dev-cf without a local dev-cf', () => {
    const { root, git, remoteFork } = repository();
    git('branch', '--quiet', '-D', 'dev-cf');
    const result = affectedBase(root);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe(`${remoteFork}\n`);
  });

  it('fails and names the missing trunk when neither exists', () => {
    const { root, git } = repository();
    git('branch', '--quiet', '-D', 'dev-cf');
    git('update-ref', '-d', 'refs/remotes/origin/dev-cf');
    const result = affectedBase(root);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('check:affected: Neither dev-cf nor origin/dev-cf exists');
  });
}, 30_000);
