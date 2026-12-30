import { loadGraphSourceRoots, loadModuleBoundaryConfig } from './workspaces.ts';

export type ModuleRuntimeKind =
  | 'browser-safe'
  | 'client'
  /** A React component without `use client`: a server render or a client module draws it, and it may hold client components. */
  | 'component'
  | 'server'
  | 'widget'
  | 'build'
  | 'generated';

/**
 * A `*` in both an entry file and its import path, as in an App's `imports`
 * pattern key, registers every production source of the area it matches;
 * graph validation expands it into those sources.
 */
export type PublicEntryDefinition = {
  id: string;
  sourceRoot: string;
  entryFile: string;
  importPath: string;
  additionalEntries?: readonly Readonly<{
    entryFile: string;
    importPath: string;
  }>[];
  runtimeKind: ModuleRuntimeKind;
};

/**
 * An app-owned public entry. The import paths follow from the files and the
 * source root defaults to the entry file's directory. An area can instead take
 * its entries from the App's package.json `imports` map.
 */
export type AppEntryDefinition = {
  id: string;
  runtimeKind: ModuleRuntimeKind;
} & ({
  entryFile: string;
  /** The area owns only the entry file, not its directory. */
  singleFile?: true;
  /** An area root other than the entry file's directory. */
  sourceRoot?: string;
  additionalEntryFiles?: readonly string[];
} | {
  sourceRoot: string;
  /**
   * Every `imports` key whose target lies in the area, and not in a more
   * specific area of the workspace, is an entry; a pattern key registers
   * every source it matches.
   */
  entriesFromImports: true;
});

export type PrivateAreaDefinition = {
  id: string;
  sourceRoot: string;
  runtimeKind: ModuleRuntimeKind;
};

export type AllowedEntryEdge = {
  from: string;
  to: string;
};

export type AllowedEntryFamily = {
  id: string;
  sourceIds: readonly string[];
  targetIds: readonly string[];
  /** Only members reach the targets: no explicit edge or other family may grant them. */
  exclusive?: true;
};

/** A package that no source under `sourceRoot` may import, even through a registered edge. */
export type ForbiddenImport = {
  sourceRoot: string;
  packageName: string;
  /** The workspace or family that forbids it, for the report. */
  declaredBy: string;
};

/**
 * A public entry whose complete value-import closure, dynamic imports
 * included and type-only imports erased, stays inside `allowedRoots` and
 * imports none of `forbiddenPackages`, however each file in it is reached.
 */
export type EntryClosure = {
  entryId: string;
  entryFiles: readonly string[];
  allowedRoots: readonly string[];
  forbiddenPackages: readonly string[];
  /** The workspace that declares it, for the report. */
  declaredBy: string;
};

export type TestSupportEntryDefinition = {
  id: string;
  entryFile: string;
  importPath: string;
};

export type ModuleBoundaryConfig = {
  strictSourceRoots: readonly string[];
  retiredSourceRoots: readonly string[];
  /**
   * Roots whose immediate child directories are independently owned business
   * modules. Runtime imports between those children must be acyclic.
   */
  acyclicModuleRoots?: readonly string[];
  publicEntries: readonly PublicEntryDefinition[];
  privateAreas: readonly PrivateAreaDefinition[];
  testSupportEntries: readonly TestSupportEntryDefinition[];
  allowedEntryEdges: readonly AllowedEntryEdge[];
  allowedEntryFamilies: readonly AllowedEntryFamily[];
  forbiddenImports?: readonly ForbiddenImport[];
  entryClosures?: readonly EntryClosure[];
};

/**
 * Public entries, private areas and allowed edges are the registered boundary
 * contract of the repository. Each workspace registers its own boundaries in
 * its `module-boundaries.ts`; see workspaces.ts. Entries whose location is
 * defined by a package's exports map are derived from that package.json, so
 * the registered import surface cannot drift from what consumers can actually
 * import. App-owned entries list only their id, files and runtime kind, or
 * take their files from the App's `imports` map; deriveAppEntries fills in
 * import paths and source roots.
 */
export const moduleBoundaryConfig: ModuleBoundaryConfig = await loadModuleBoundaryConfig();

/** The production and App tooling roots the graph validator walks, from the workspaces themselves. */
export const moduleBoundarySourceRoots = await loadGraphSourceRoots();
