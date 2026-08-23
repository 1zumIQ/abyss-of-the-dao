import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { workshopUnitForceRerunPatterns } from './contract';
import {
  fingerprintGitState,
  resolveWorkshopUnitGitPaths,
} from './state';

const projectRoot = execFileSync(
  'git',
  ['rev-parse', '--show-toplevel'],
  { encoding: 'utf8' },
).trim();

describe('Workshop affected-unit state', () => {
  it('derives the transitive workspace closure from pnpm', () => {
    const paths = resolveWorkshopUnitGitPaths({ repositoryRoot: projectRoot });

    expect(paths).toEqual(expect.arrayContaining([
      'apps/workshop',
      'packages/auth',
      'packages/config',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
    ]));
    expect(paths).not.toContain('docs');
  });

  describe('Git representation normalization', () => {
    const repositoryRoot = mkdtempSync(join(tmpdir(), 'workshop-unit-state-'));
    const relevantPaths = ['packages/auth', 'packages/config'];
    let comparisonCommit: string;

    function git(args: readonly string[]): string {
      return execFileSync(
        'git',
        [
          '-c',
          'core.fsmonitor=false',
          '-c',
          'core.hooksPath=/dev/null',
          '-c',
          'commit.gpgsign=false',
          ...args,
        ],
        { cwd: repositoryRoot, encoding: 'utf8' },
      ).trim();
    }

    function write(pathname: string, content: string): void {
      const absolutePath = join(repositoryRoot, pathname);
      mkdirSync(dirname(absolutePath), { recursive: true });
      writeFileSync(absolutePath, content);
    }

    function fingerprint(): string {
      return fingerprintGitState({
        comparisonCommit,
        forceRerunPatterns: workshopUnitForceRerunPatterns(),
        relevantPaths,
        repositoryRoot,
      });
    }

    beforeAll(() => {
      git(['init', '--quiet']);
      git(['config', 'user.email', 'cache-test@daoyuan.local']);
      git(['config', 'user.name', 'DaoYuan Cache Test']);
      write('packages/config/testing/vitest-setup.ts', 'export const setup = 1;\n');
      write('packages/auth/src/browser/index.ts', 'export const auth = 1;\n');
      write('apps/wiki/vitest.config.ts', 'export default {};\n');
      write('docs/architecture/project-structure.md', '# Structure\n');
      git(['add', '.']);
      git(['commit', '--quiet', '-m', 'test: establish fixture']);
      comparisonCommit = git(['rev-parse', 'HEAD']);
    });

    afterAll(() => {
      rmSync(repositoryRoot, { force: true, recursive: true });
    });

    it('keys observable changed paths instead of their Git storage layer', () => {
      const baseline = fingerprint();

      write('packages/config/testing/vitest-setup.ts', 'export const setup = 2;\n');
      git(['add', 'packages/config/testing/vitest-setup.ts']);
      const stagedSetup = fingerprint();
      expect(stagedSetup).not.toBe(baseline);

      git(['commit', '--quiet', '-m', 'test: change setup']);
      expect(fingerprint()).toBe(stagedSetup);

      write('packages/auth/src/browser/index.ts', 'export const auth = 2;\n');
      git(['add', 'packages/auth/src/browser/index.ts']);
      const stagedDependency = fingerprint();
      expect(stagedDependency).not.toBe(stagedSetup);

      git(['commit', '--quiet', '-m', 'test: change dependency']);
      expect(fingerprint()).toBe(stagedDependency);

      write('docs/architecture/project-structure.md', '# Updated structure\n');
      git(['add', 'docs/architecture/project-structure.md']);
      expect(fingerprint()).toBe(stagedDependency);

      git(['commit', '--quiet', '-m', 'docs: update fixture']);
      write('apps/wiki/vitest.config.ts', 'export default { test: {} };\n');
      git(['add', 'apps/wiki/vitest.config.ts']);
      expect(fingerprint()).not.toBe(stagedDependency);
    });
  });
});
