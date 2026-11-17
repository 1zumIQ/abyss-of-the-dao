import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  resolvePackageImportsTargets,
  type PackageImports,
} from '@daoyuan/build-analysis/module-resolver';
import type { AppEntryDefinition, PublicEntryDefinition } from './config';

/**
 * App-owned entries have no exports map, but their import paths still follow
 * from the entry file: an app's package.json `imports` key when one resolves
 * to the file, otherwise the app's `@/` alias for `src`, without `/index` and
 * TypeScript extensions. The config therefore lists only what cannot be
 * derived: the id, the files, the runtime kind and an irregular source root.
 * An area may instead take its entries from the `imports` map itself, so a
 * provider added under a pattern key needs no registration. Keys resolve under
 * the Cloudflare conditions the import graph follows.
 */
type SubpathImport = Readonly<{
  key: string;
  /** Project-relative; a pattern key's target keeps its `*`. */
  target: string;
}>;

type AppImports = Readonly<{
  imports: PackageImports;
  subpathImports: readonly SubpathImport[];
}>;

const importsByPackage = new Map<string, AppImports>();

export function deriveAppEntries(
  repoRoot: string,
  definitions: readonly AppEntryDefinition[],
  privateAreaRoots: readonly string[],
): PublicEntryDefinition[] {
  const areaRoots = [...definitions.map(areaRoot), ...privateAreaRoots];
  return definitions.map((definition) => {
    const sourceRoot = areaRoot(definition);
    const [main, ...additional] = 'entriesFromImports' in definition
      ? importsEntries(repoRoot, definition.id, sourceRoot, areaRoots)
      : [definition.entryFile, ...(definition.additionalEntryFiles ?? [])].map((entryFile) => ({
        entryFile,
        importPath: appImportPath(repoRoot, entryFile),
      }));
    return {
      id: definition.id,
      sourceRoot,
      entryFile: main.entryFile,
      importPath: main.importPath,
      ...(additional.length > 0 ? { additionalEntries: additional } : {}),
      runtimeKind: definition.runtimeKind,
    };
  });
}

function areaRoot(definition: AppEntryDefinition): string {
  if ('entriesFromImports' in definition) return definition.sourceRoot;
  return definition.sourceRoot
    ?? (definition.singleFile ? definition.entryFile : path.posix.dirname(definition.entryFile));
}

/** The `imports` keys whose targets this area, and no more specific one, owns. */
function importsEntries(
  repoRoot: string,
  id: string,
  sourceRoot: string,
  areaRoots: readonly string[],
): { entryFile: string; importPath: string }[] {
  const nestedRoots = areaRoots.filter((root) => root !== sourceRoot && isUnder(root, sourceRoot));
  const entries = appImportsOf(repoRoot, appOf(sourceRoot)).subpathImports
    .filter(({ target }) => {
      const owned = target.split('*', 1)[0];
      return isUnder(owned, sourceRoot) && !nestedRoots.some((root) => isUnder(owned, root));
    })
    .map(({ key, target }) => ({ entryFile: target, importPath: key }));
  if (entries.length === 0) throw new Error(`No imports key of ${appOf(sourceRoot)} targets ${id} (${sourceRoot}).`);
  return entries;
}

export function appImportPath(repoRoot: string, entryFile: string): string {
  const app = appOf(entryFile);
  const appPath = entryFile.slice(app.length + 1);
  const { imports, subpathImports } = appImportsOf(repoRoot, app);
  const specifiers = new Set(subpathImports.flatMap(({ key, target }) => {
    const specifier = specifierOf(key, target, entryFile);
    // An exact key or another pattern may claim the specifier first.
    return specifier !== null && resolveTarget(app, imports, specifier) === entryFile ? [specifier] : [];
  }));
  if (specifiers.size > 1) {
    throw new Error(`${entryFile} is the target of several imports keys: ${[...specifiers].join(', ')}.`);
  }
  const [specifier] = specifiers;
  if (specifier) return specifier;

  const sourcePath = appPath.match(/^src\/(.+)$/u)?.[1];
  if (!sourcePath) throw new Error(`${entryFile} is outside src and has no imports key.`);
  return `@/${sourcePath.replace(/(?:\/index)?\.tsx?$/u, '')}`;
}

function specifierOf(key: string, target: string, file: string): string | null {
  if (!target.includes('*')) return target === file ? key : null;
  const [prefix, suffix] = target.split('*') as [string, string];
  if (!file.startsWith(prefix) || !file.endsWith(suffix) || file.length < prefix.length + suffix.length) {
    return null;
  }
  return key.replace('*', file.slice(prefix.length, file.length - suffix.length));
}

function resolveTarget(app: string, imports: PackageImports, specifier: string): string | null {
  const target = resolvePackageImportsTargets(imports, specifier).find((value) => value.startsWith('./'));
  return target === undefined ? null : path.posix.join(app, target);
}

function appImportsOf(repoRoot: string, app: string): AppImports {
  const packagePath = path.join(repoRoot, app, 'package.json');
  const cached = importsByPackage.get(packagePath);
  if (cached) return cached;

  const imports = (JSON.parse(readFileSync(packagePath, 'utf8')) as { imports?: PackageImports }).imports ?? {};
  const subpathImports = Object.keys(imports).flatMap((key) => {
    // A pattern key resolves to its own target pattern; a null target excludes.
    const target = resolveTarget(app, imports, key);
    return target === null ? [] : [{ key, target }];
  });
  const loaded = { imports, subpathImports };
  importsByPackage.set(packagePath, loaded);
  return loaded;
}

function appOf(file: string): string {
  const app = file.match(/^apps\/[^/]+(?=\/)/u)?.[0];
  if (!app) throw new Error(`${file} is not an app-owned file.`);
  return app;
}

function isUnder(file: string, root: string): boolean {
  return file === root || file.startsWith(`${root}/`);
}
