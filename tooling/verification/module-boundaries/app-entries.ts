import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppEntryDefinition, PublicEntryDefinition } from './config';

/**
 * App-owned entries have no exports map, but their import paths still follow
 * from the entry file: an app's package.json `imports` key when one targets
 * the file, otherwise the app's `@/` alias for `src`, without `/index` and
 * TypeScript extensions. The config therefore lists only what cannot be
 * derived: the id, the files, the runtime kind and an irregular source root.
 */
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const subpathImportsByApp = new Map<string, ReadonlyMap<string, readonly string[]>>();

export function deriveAppEntries(
  definitions: readonly AppEntryDefinition[],
): PublicEntryDefinition[] {
  return definitions.map((definition) => ({
    id: definition.id,
    sourceRoot: definition.sourceRoot
      ?? (definition.singleFile ? definition.entryFile : path.posix.dirname(definition.entryFile)),
    entryFile: definition.entryFile,
    importPath: appImportPath(definition.entryFile),
    ...(definition.additionalEntryFiles
      ? {
        additionalEntries: definition.additionalEntryFiles.map((entryFile) => ({
          entryFile,
          importPath: appImportPath(entryFile),
        })),
      }
      : {}),
    runtimeKind: definition.runtimeKind,
  }));
}

export function appImportPath(entryFile: string): string {
  const [, app, appPath] = entryFile.match(/^apps\/([^/]+)\/(.+)$/u) ?? [];
  if (!app || !appPath) throw new Error(`${entryFile} is not an app-owned file.`);

  const subpathImports = subpathImportsOf(app).get(appPath) ?? [];
  if (subpathImports.length > 1) {
    throw new Error(`${entryFile} is the target of several imports keys: ${subpathImports.join(', ')}.`);
  }
  if (subpathImports.length === 1) return subpathImports[0];

  const sourcePath = appPath.match(/^src\/(.+)$/u)?.[1];
  if (!sourcePath) throw new Error(`${entryFile} is outside src and has no imports key.`);
  return `@/${sourcePath.replace(/(?:\/index)?\.tsx?$/u, '')}`;
}

/** Maps each `imports` target, under any condition, to the keys that reach it. */
function subpathImportsOf(app: string): ReadonlyMap<string, readonly string[]> {
  const cached = subpathImportsByApp.get(app);
  if (cached) return cached;

  const packageJson = JSON.parse(
    readFileSync(path.join(repoRoot, 'apps', app, 'package.json'), 'utf8'),
  ) as { imports?: Record<string, unknown> };
  const keysByTarget = new Map<string, string[]>();
  const collect = (key: string, target: unknown): void => {
    if (typeof target === 'string') {
      const file = path.posix.normalize(target);
      const keys = keysByTarget.get(file) ?? [];
      if (!keys.includes(key)) keysByTarget.set(file, [...keys, key]);
    } else if (typeof target === 'object' && target !== null) {
      for (const conditionTarget of Object.values(target)) collect(key, conditionTarget);
    }
  };
  for (const [key, target] of Object.entries(packageJson.imports ?? {})) collect(key, target);

  subpathImportsByApp.set(app, keysByTarget);
  return keysByTarget;
}
