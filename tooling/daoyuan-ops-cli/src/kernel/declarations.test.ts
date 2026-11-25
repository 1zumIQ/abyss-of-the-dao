import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { declarationPaths } from './declarations';

let repository: string | undefined;

function repositoryWith(files: readonly string[]): string {
  repository = mkdtempSync(join(tmpdir(), 'daoyuan-declarations-'));
  for (const directory of ['apps', 'tooling']) mkdirSync(join(repository, directory));
  for (const file of files) {
    mkdirSync(dirname(join(repository, file)), { recursive: true });
    writeFileSync(join(repository, file), '');
  }
  return repository;
}

afterEach(() => {
  if (repository) rmSync(repository, { recursive: true, force: true });
  repository = undefined;
});

describe('declaration discovery', () => {
  it('finds the declarations at the root of App and tooling workspaces', () => {
    expect(declarationPaths(repositoryWith([
      'apps/wiki/daoyuan.config.ts',
      'apps/plain/package.json',
      'tooling/data-operations/daoyuan.config.ts',
      'tooling/plain/package.json',
    ]))).toEqual(['apps/wiki', 'tooling/data-operations']);
  });

  it('reads no declaration from a package or from below a workspace root', () => {
    expect(declarationPaths(repositoryWith([
      'packages/data/daoyuan.config.ts',
      // Where this CLI keeps its own fixture declarations.
      'tooling/daoyuan-ops-cli/src/kernel/testing/fixture-app/daoyuan.config.ts',
      'apps/wiki/tooling/daoyuan.config.ts',
    ]))).toEqual([]);
  });
});
