import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { pathListChangedSince } from '../change-surface/git.ts';
import { readsPathInventory, type PlanDryRunTask } from '../ci-plan/plan.ts';
import { pathInventory, pathInventoryVariable } from '../path-inventory.ts';

const repositories: string[] = [];

function repository(): string {
  const root = mkdtempSync(join(tmpdir(), 'daoyuan-path-inventory-'));
  repositories.push(root);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
  git('init', '-q');
  writeFileSync(join(root, '.gitignore'), 'ignored/\n');
  writeFileSync(join(root, 'a.md'), '# A\n');
  writeFileSync(join(root, 'b.ts'), 'export {};\n');
  git('add', '.');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'base');
  return root;
}

afterEach(() => {
  for (const root of repositories.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('path inventory', () => {
  it('changes when a path is added, removed or renamed, and not when a file changes', () => {
    const root = repository();
    const base = pathInventory(root);

    writeFileSync(join(root, 'b.ts'), 'export const b = 1;\n');
    expect(pathInventory(root)).toBe(base);
    expect(pathListChangedSince({ root }, 'HEAD')).toBe(false);

    // Ignored files never satisfy a reference, so they are not part of it.
    mkdirSync(join(root, 'ignored'));
    writeFileSync(join(root, 'ignored/local.md'), '');
    expect(pathInventory(root)).toBe(base);
    expect(pathListChangedSince({ root }, 'HEAD')).toBe(false);

    writeFileSync(join(root, 'c.ts'), '');
    const added = pathInventory(root);
    expect(added).not.toBe(base);
    expect(pathListChangedSince({ root }, 'HEAD')).toBe(true);
    unlinkSync(join(root, 'c.ts'));
    expect(pathInventory(root)).toBe(base);

    renameSync(join(root, 'b.ts'), join(root, 'd.ts'));
    expect(pathInventory(root)).not.toBe(base);
    expect(pathListChangedSince({ root }, 'HEAD')).toBe(true);
    renameSync(join(root, 'd.ts'), join(root, 'b.ts'));

    unlinkSync(join(root, 'a.md'));
    expect(pathInventory(root)).not.toBe(base);
    expect(pathListChangedSince({ root }, 'HEAD')).toBe(true);
  });

  it('selects the tasks that hash it when a change moves a path', () => {
    const task = (env: readonly string[]): PlanDryRunTask => ({
      taskId: '@daoyuan/verification#test:repo-docs',
      command: 'vitest run',
      dependencies: [],
      dependents: [],
      cache: { status: 'MISS' },
      environmentVariables: { specified: { env } },
    });

    expect(readsPathInventory(task(['CI', pathInventoryVariable, 'NODE_ENV']))).toBe(true);
    expect(readsPathInventory(task(['CI', 'NODE_ENV']))).toBe(false);
  });
});
