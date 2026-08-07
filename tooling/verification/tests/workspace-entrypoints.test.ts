import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type TsConfig = {
  compilerOptions?: {
    paths?: Record<string, string[]>;
  };
};

const root = process.cwd();

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(resolve(root, path), 'utf8')) as T;
}

function workspaceTsConfigPaths(): string[] {
  return ['apps', 'packages'].flatMap((workspaceRoot) => readdirSync(
    resolve(root, workspaceRoot),
    { withFileTypes: true },
  )
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${workspaceRoot}/${entry.name}/tsconfig.json`)
    .filter((tsconfigPath) => existsSync(resolve(root, tsconfigPath))));
}

describe('workspace package entrypoints', () => {
  it('resolves cross-workspace imports through package exports', () => {
    const bypasses = workspaceTsConfigPaths().flatMap((tsconfigPath) => {
      const tsconfig = readJson<TsConfig>(tsconfigPath);
      return Object.keys(tsconfig.compilerOptions?.paths ?? {})
        .filter((alias) => alias.startsWith('@daoyuan/'))
        .map((alias) => `${tsconfigPath}: ${alias}`);
    });

    expect(bypasses).toEqual([]);
  });
});
