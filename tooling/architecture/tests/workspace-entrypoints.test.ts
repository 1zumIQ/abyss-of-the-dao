import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type PackageJson = {
  name: string;
  exports?: Record<string, unknown>;
};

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

function packageEntrypoints(packagePath: string): string[] {
  const packageJson = readJson<PackageJson>(`${packagePath}/package.json`);
  return Object.keys(packageJson.exports ?? {}).map((entrypoint) => (
    entrypoint === '.' ? packageJson.name : `${packageJson.name}${entrypoint.slice(1)}`
  ));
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

  it.each([
    ['packages/schema', '### 6.1 `@daoyuan/schema`', '### 6.2 `@daoyuan/config`'],
    ['packages/catalog', '### 6.4 `@daoyuan/catalog`', '### 6.5 `@daoyuan/catalog-data`'],
    ['packages/catalog-data', '### 6.5 `@daoyuan/catalog-data`', '### 6.6 `@daoyuan/monitoring`'],
    ['packages/monitoring', '### 6.6 `@daoyuan/monitoring`', '## 7. Auth'],
    ['packages/auth', '## 7. Auth', '## 8. Catalog Data'],
  ])('documents every public entrypoint for %s', (packagePath, heading, nextHeading) => {
    const architecture = readFileSync(
      resolve(root, 'docs/architecture/project-structure.md'),
      'utf8',
    );
    const section = architecture.split(heading)[1]?.split(nextHeading)[0] ?? '';

    for (const entrypoint of packageEntrypoints(packagePath)) {
      expect(section).toContain(entrypoint);
    }
  });
});
