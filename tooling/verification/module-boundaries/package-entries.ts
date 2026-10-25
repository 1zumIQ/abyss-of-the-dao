import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ModuleRuntimeKind, PublicEntryDefinition } from './config.ts';

/**
 * Public entries whose location is defined by a package exports map are
 * derived from that package.json when the registry loads, so the registered
 * import surface cannot drift from what consumers can actually import. Adding
 * an export to the package automatically registers it as a boundary entry.
 * Each package declares how its exports map to entries in its own
 * module-boundaries.ts.
 */
export type PackageEntryDerivation = {
  /** Entry id prefix; defaults to the package name without its scope. */
  idPrefix?: string;
  runtimeKind: ModuleRuntimeKind | ((key: string, target: string) => ModuleRuntimeKind);
  /**
   * 'capability-directory' names an entry after its directory below `src`:
   * `src/dymod/contracts.ts` and `src/dymod/media-types.ts` form `domain.dymod`.
   */
  toId?: 'capability-directory' | ((key: string, target: string) => string);
  idMap?: Readonly<Record<string, string>>;
  skip?: (key: string, target: string) => boolean;
  /**
   * 'file' registers every export key as its own entry.
   * 'directory' groups a main export with sibling files under the same
   * directory as additional entries, so one directory exposes one boundary
   * entry with multiple import paths.
   * 'package' makes the whole `src` tree of a single-capability package one
   * area whose exports are its public entries.
   */
  grouping: 'file' | 'directory' | 'package';
  /**
   * Directory grouping only: project-relative source directories that each form
   * one area with every export below them, including nested directories. The
   * directory's index export, else its first export, is the main entry.
   */
  areaRoots?: readonly string[];
};

type ExportSource = PackageEntryDerivation & {
  /** Project-relative package directory, such as `packages/ui`. */
  packageDir: string;
  idPrefix: string;
  importPrefix: string;
};

const defaultToId = (prefix: string) => (key: string) =>
  `${prefix}.${key.slice(2).replace(/\.[^./]*$/, '').replaceAll('/', '-')}`;

const capabilityDirectoryId = (prefix: string) => (_key: string, target: string) => (
  `${prefix}.${path.posix.dirname(target).replace(/^packages\/[^/]+\/src\/?/u, '').replaceAll('/', '.')}`
);

type ExportKey = { key: string; target: string };

function loadExports(source: ExportSource, exportsMap: unknown): ExportKey[] {
  const packageJsonPath = `${source.packageDir}/package.json`;
  if (typeof exportsMap !== 'object' || exportsMap === null) {
    throw new Error(`No exports map in ${packageJsonPath}; cannot derive boundary entries.`);
  }
  const { packageDir } = source;
  const entries = Object.entries(exportsMap as Record<string, unknown>);
  const seen = new Set<string>();
  return entries
    .filter(([key]) => key.startsWith('./'))
    .filter(([key, target]) => !source.skip?.(key, target as string))
    .map(([key, target]): ExportKey => {
      if (typeof target !== 'string') {
        throw new Error(`Export ${packageJsonPath} ${key} is not a plain file target; cannot derive a boundary entry.`);
      }
      if (seen.has(key)) throw new Error(`Duplicate export key ${key} in ${packageJsonPath}.`);
      seen.add(key);
      return { key, target: path.posix.join(packageDir, target.replace(/^\.\//, '')) };
    });
}

function entryId(source: ExportSource, key: string, target: string): string {
  const toId = source.toId === 'capability-directory'
    ? capabilityDirectoryId(source.idPrefix)
    : source.toId;
  return source.idMap?.[key] ?? toId?.(key, target) ?? defaultToId(source.idPrefix)(key);
}

function isIndexTarget(target: string): boolean {
  return /^index\./.test(path.posix.basename(target));
}

function deriveFromSource(source: ExportSource, exportsMap: unknown): PublicEntryDefinition[] {
  const exports = loadExports(source, exportsMap);
  if (exports.length === 0) return [];

  if (source.grouping === 'package') {
    const [main, ...rest] = exports;
    return [{
      id: source.idPrefix,
      sourceRoot: path.posix.join(source.packageDir, 'src'),
      entryFile: main.target,
      importPath: `${source.importPrefix}/${main.key.slice(2)}`,
      ...(rest.length > 0 ? {
        additionalEntries: rest.map(({ key, target }) => ({
          entryFile: target,
          importPath: `${source.importPrefix}/${key.slice(2)}`,
        })),
      } : {}),
      runtimeKind: typeof source.runtimeKind === 'function'
        ? source.runtimeKind(main.key, main.target)
        : source.runtimeKind,
    }];
  }

  if (source.grouping === 'file') {
    return exports.map(({ key, target }) => ({
      id: entryId(source, key, target),
      sourceRoot: isIndexTarget(target) ? path.posix.dirname(target) : target,
      entryFile: target,
      importPath: `${source.importPrefix}/${key.slice(2)}`,
      runtimeKind: typeof source.runtimeKind === 'function' ? source.runtimeKind(key, target) : source.runtimeKind,
    }));
  }

  const consumed = new Set<string>();
  const entries: PublicEntryDefinition[] = [];
  const areaRoots = [...(source.areaRoots ?? [])].sort((left, right) => right.length - left.length);
  for (const root of areaRoots) {
    const members = exports.filter((entry) => (
      !consumed.has(entry.key) && entry.target.startsWith(`${root}/`)
    ));
    if (members.length === 0) {
      throw new Error(`Area root ${root} of ${source.packageDir} has no export.`);
    }
    const main = members.find((member) => path.posix.dirname(member.target) === root && isIndexTarget(member.target))
      ?? members[0];
    const additional = members
      .filter((member) => member !== main)
      .map(({ key, target }) => ({
        entryFile: target,
        importPath: `${source.importPrefix}/${key.slice(2)}`,
      }));
    for (const member of members) consumed.add(member.key);
    entries.push({
      id: source.idMap?.[main.key] ?? (source.toId === 'capability-directory'
        ? `${source.idPrefix}.${root.replace(/^packages\/[^/]+\/src\/?/u, '').replaceAll('/', '.')}`
        : entryId(source, main.key, main.target)),
      sourceRoot: root,
      entryFile: main.target,
      importPath: `${source.importPrefix}/${main.key.slice(2)}`,
      ...(additional.length > 0 ? { additionalEntries: additional } : {}),
      runtimeKind: typeof source.runtimeKind === 'function'
        ? source.runtimeKind(main.key, main.target)
        : source.runtimeKind,
    });
  }

  const byDir = new Map<string, ExportKey[]>();
  for (const entry of exports.filter((entry) => !consumed.has(entry.key))) {
    const dir = path.posix.dirname(entry.target);
    byDir.set(dir, [...(byDir.get(dir) ?? []), entry]);
  }

  for (const [dir, members] of byDir) {
    const indexMain = members.find((member) => isIndexTarget(member.target));
    if (!indexMain) continue;
    const additional = members
      .filter((member) => member !== indexMain)
      .map(({ key, target }) => ({
        entryFile: target,
        importPath: `${source.importPrefix}/${key.slice(2)}`,
      }));
    for (const member of members) consumed.add(member.key);
    entries.push({
      id: entryId(source, indexMain.key, indexMain.target),
      sourceRoot: dir,
      entryFile: indexMain.target,
      importPath: `${source.importPrefix}/${indexMain.key.slice(2)}`,
      ...(additional.length > 0 ? { additionalEntries: additional } : {}),
      runtimeKind: typeof source.runtimeKind === 'function'
        ? source.runtimeKind(indexMain.key, indexMain.target)
        : source.runtimeKind,
    });
  }
  for (const [dir, members] of byDir) {
    const open = members.filter((member) => !consumed.has(member.key));
    if (open.length === 0) continue;
    // An explicitly mapped member names the group, whatever the export order.
    const main = open.find(({ key }) => source.idMap?.[key] !== undefined) ?? open[0];
    const sameDir = open.filter((member) => member !== main);
    const sameDirKeys = new Set(sameDir.map(({ key }) => key));
    const nested = exports.filter(
      (entry) =>
        !consumed.has(entry.key) &&
        !sameDirKeys.has(entry.key) &&
        entry.key !== main.key &&
        entry.target.startsWith(`${dir}/`),
    );
    const additional = [...sameDir, ...nested].map(({ key, target }) => ({
      entryFile: target,
      importPath: `${source.importPrefix}/${key.slice(2)}`,
    }));
    for (const member of [...open, ...nested]) consumed.add(member.key);
    entries.push({
      id: entryId(source, main.key, main.target),
      sourceRoot: dir,
      entryFile: main.target,
      importPath: `${source.importPrefix}/${main.key.slice(2)}`,
      ...(additional.length > 0 ? { additionalEntries: additional } : {}),
      runtimeKind: typeof source.runtimeKind === 'function'
        ? source.runtimeKind(main.key, main.target)
        : source.runtimeKind,
    });
  }
  return entries;
}

/** Derives a package's public entries from its package.json exports map. */
export function derivePackageEntries(
  repoRoot: string,
  packageDir: string,
  derivation: PackageEntryDerivation,
): PublicEntryDefinition[] {
  const packageJson = JSON.parse(
    readFileSync(path.join(repoRoot, packageDir, 'package.json'), 'utf8'),
  ) as { name?: unknown; exports?: unknown };
  if (typeof packageJson.name !== 'string') {
    throw new Error(`${packageDir}/package.json has no name; cannot derive boundary entries.`);
  }
  return deriveFromSource({
    ...derivation,
    packageDir,
    idPrefix: derivation.idPrefix ?? packageJson.name.replace(/^@[^/]+\//u, ''),
    importPrefix: packageJson.name,
  }, packageJson.exports);
}
