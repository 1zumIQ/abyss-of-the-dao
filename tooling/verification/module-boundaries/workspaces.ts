import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { appImportPath, deriveAppEntries } from './app-entries.ts';
import type {
  AllowedEntryEdge,
  AllowedEntryFamily,
  AppEntryDefinition,
  EntryClosure,
  ForbiddenImport,
  ModuleBoundaryConfig,
  PrivateAreaDefinition,
  PublicEntryDefinition,
  TestSupportEntryDefinition,
} from './config.ts';
import { selectEntryIds, type EntryPredicate, type RegisteredAreas } from './entry-selection.ts';
import { derivePackageEntries, type PackageEntryDerivation } from './package-entries.ts';

/**
 * Each workspace registers its own boundaries in a `module-boundaries.ts` file
 * at its root, so a change registers its areas and imports beside the code it
 * changes. Paths are project-relative and must stay inside the workspace;
 * edges and family memberships may only start from the workspace's own areas.
 *
 * Lint loads the linted workspace and its direct workspace dependencies only,
 * matching the Turbo inputs of its `^boundaries` dependency, so a registration
 * change reruns the lint tasks that can observe it. The graph validator and
 * the change-surface report load every workspace.
 */
export const workspaceBoundaryFile = 'module-boundaries.ts';

export type WorkspaceBoundaries = {
  /** How the package exports map registers public entries (packages only). */
  packageEntries?: PackageEntryDerivation;
  /** App-owned public entries; their import paths follow from the files or the `imports` map. */
  entries?: readonly AppEntryDefinition[];
  privateAreas?: readonly PrivateAreaDefinition[];
  /**
   * Leaves that only unit tests outside their scope may import. App import
   * paths follow from the files; package entries name their export.
   */
  testSupportEntries?: readonly Readonly<{ id: string; entryFile: string; importPath?: string }>[];
  /** Allowed imports from this workspace's areas, keyed by source area. */
  allowedEdges?: Readonly<Record<string, readonly string[]>>;
  /** Areas of this workspace that join an entry family, keyed by family. */
  entryFamilies?: Readonly<Record<string, readonly string[]>>;
  /** Families whose targets this workspace owns, keyed by family. */
  entryFamilyTargets?: Readonly<Record<string, readonly string[]>>;
  /**
   * Families of this workspace whose targets only their members may import:
   * no explicit edge or other family may grant one of their targets.
   */
  exclusiveEntryFamilies?: readonly string[];
  /**
   * Packages that must never be imported, even through a registered edge or
   * family: by any source of this workspace, or by every member of a family
   * whose targets this workspace owns.
   */
  forbiddenImports?: Readonly<{
    workspace?: readonly string[];
    families?: Readonly<Record<string, readonly string[]>>;
  }>;
  /**
   * Public entries of this workspace whose complete value-import closure,
   * dynamic imports included and type-only imports erased, stays inside
   * `allowedRoots` and imports none of `forbiddenPackages`, however each file
   * in it is reached. Allowed roots are project-relative and may lie outside
   * the workspace.
   */
  entryClosures?: readonly Readonly<{
    entry: string;
    /**
     * Only these import paths of the entry, when an entry groups several
     * (a package's exports under `grouping: 'package'`): the closure then
     * starts at their files alone.
     */
    importPaths?: readonly string[];
    allowedRoots: readonly string[];
    forbiddenPackages?: readonly string[];
  }>[];
  srcTopLevelRoots?: readonly string[];
  strictSourceRoots?: readonly string[];
  retiredSourceRoots?: readonly string[];
  /**
   * Source roots the graph validator walks besides `src` and the
   * `srcTopLevelRoots`, such as build tooling whose top level is not held to
   * registered areas.
   */
  additionalSourceRoots?: readonly string[];
  /**
   * Roots whose immediate child directories are independently owned business
   * modules. Runtime imports between those children must be acyclic.
   */
  acyclicModuleRoots?: readonly string[];
  /**
   * Workspaces whose source this workspace imports without a package
   * dependency, such as E2E fixtures exercising app entries. Lint loads their
   * registries too, so the workspace's lint task must also depend on each
   * one's `#boundaries` task.
   */
  sourceImports?: readonly string[];
};

type PredicateFamily = Readonly<{
  id: string;
  sources: EntryPredicate;
  targets: EntryPredicate;
}>;

/**
 * App code may use the design system and i18n without registering each
 * import: these grants record no coupling between business modules and invert
 * no layer. The predicates resolve into exact ID lists when the registry
 * loads, so a new app area or package export is covered as soon as it is
 * registered. Runtime-kind and private-area checks still apply. Packages,
 * including monitoring and i18n, still need explicit edges or declared
 * families. See the 2026-10-21 amendment of the entry-family ADR.
 */
const predicateFamilies: readonly PredicateFamily[] = [
  {
    id: 'app-ui-design-system',
    sources: { under: ['apps'], runtimeKinds: ['client'] },
    targets: { under: ['packages/ui'], publicEntriesOnly: true },
  },
  {
    id: 'app-i18n',
    sources: { under: ['apps'] },
    targets: { under: ['packages/i18n'], publicEntriesOnly: true },
  },
];

type LoadedWorkspace = {
  dir: string;
  boundaries: WorkspaceBoundaries;
};

const defaultRepoRoot = fileURLToPath(new URL('../../../', import.meta.url));

/** The `packages` patterns of pnpm-workspace.yaml: a directory or `<parent>/*`. */
function workspacePatterns(workspaceManifest: string): string[] {
  const block = workspaceManifest.match(/^packages:\n((?:[ \t]+-[^\n]*\n)+)/mu)?.[1] ?? '';
  return [...block.matchAll(/-\s*['"]?([^'"\n]+?)['"]?\s*$/gmu)].map((match) => match[1]);
}

/** Project-relative workspace directories, following pnpm-workspace.yaml. */
export function listWorkspaceDirs(repoRoot = defaultRepoRoot): string[] {
  const manifest = readFileSync(path.join(repoRoot, 'pnpm-workspace.yaml'), 'utf8');
  return workspacePatterns(manifest).flatMap((pattern) => {
    if (!pattern.endsWith('/*')) return [pattern];
    const parent = pattern.slice(0, -2);
    const absoluteParent = path.join(repoRoot, parent);
    if (!existsSync(absoluteParent)) return [];
    return readdirSync(absoluteParent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${parent}/${entry.name}`);
  })
    .filter((dir) => existsSync(path.join(repoRoot, dir, 'package.json')))
    .sort();
}

/**
 * The workspace directories among a tree's project-relative files, such as a
 * git revision's, matched as listWorkspaceDirs matches directories on disk.
 */
export function workspaceDirsAmong(workspaceManifest: string, files: readonly string[]): string[] {
  const patterns = workspacePatterns(workspaceManifest);
  return files
    .filter((file) => path.posix.basename(file) === 'package.json')
    .map((file) => path.posix.dirname(file))
    .filter((dir) => patterns.some((pattern) => (
      pattern.endsWith('/*') ? path.posix.dirname(dir) === pattern.slice(0, -2) : dir === pattern
    )))
    .sort();
}

/**
 * The roots the graph validator walks, so that adding a workspace or a root
 * under `src` registers nothing outside that workspace; a root outside `src`
 * also needs a glob in the `validate:module-boundaries` inputs, which the
 * workspace boundary test checks. Production roots are every
 * workspace's `src`, the `srcTopLevelRoots` its registry names and its
 * `additionalSourceRoots`; tooling roots are each App's `tooling`, whose
 * imports of App sources are checked apart.
 */
export async function loadGraphSourceRoots(
  repoRoot = defaultRepoRoot,
): Promise<{ production: readonly string[]; tooling: readonly string[] }> {
  const dirs = listWorkspaceDirs(repoRoot);
  const registered = new Map((await loadWorkspaces(repoRoot, dirs)).map(({ dir, boundaries }) => [
    dir,
    [
      ...boundaries.srcTopLevelRoots ?? [],
      ...(boundaries.additionalSourceRoots ?? []).map((root) => {
        if (!root.startsWith(`${dir}/`)) {
          throw new Error(`${dir}/${workspaceBoundaryFile} additional source root ${root} is outside the workspace.`);
        }
        if (!existsSync(path.join(repoRoot, root))) {
          throw new Error(`${dir}/${workspaceBoundaryFile} additional source root ${root} does not exist.`);
        }
        return root;
      }),
    ],
  ]));
  const has = (dir: string, child: string) => existsSync(path.join(repoRoot, dir, child));
  const roots = [...new Set(dirs.flatMap((dir) => [
    ...(has(dir, 'src') ? [`${dir}/src`] : []),
    ...registered.get(dir) ?? [],
  ]))];
  return {
    // A registered root inside another root is walked with it.
    production: roots.filter((root) => !roots.some((other) => root.startsWith(`${other}/`))),
    tooling: dirs.filter((dir) => dir.startsWith('apps/') && has(dir, 'tooling')).map((dir) => `${dir}/tooling`),
  };
}

/** The registry of every workspace, for the graph validator and reports. */
export async function loadModuleBoundaryConfig(
  repoRoot = defaultRepoRoot,
): Promise<ModuleBoundaryConfig> {
  const workspaces = await loadWorkspaces(repoRoot, listWorkspaceDirs(repoRoot));
  return composeModuleBoundaryConfig(repoRoot, workspaces, { complete: true });
}

/**
 * The registry visible to lint in `cwd`: the workspace containing it and its
 * direct workspace dependencies. Outside a workspace, every workspace loads.
 */
export async function loadScopedModuleBoundaryConfig(
  cwd: string,
  repoRoot = defaultRepoRoot,
): Promise<{ config: ModuleBoundaryConfig; workspaceDirs: readonly string[] | null }> {
  const workspaceDir = containingWorkspaceDir(repoRoot, cwd);
  if (!workspaceDir) {
    return { config: await loadModuleBoundaryConfig(repoRoot), workspaceDirs: null };
  }
  const [own] = await loadWorkspaces(repoRoot, [workspaceDir]);
  const workspaceDirs = [...new Set([
    workspaceDir,
    ...directWorkspaceDependencyDirs(repoRoot, workspaceDir),
    ...(own?.boundaries.sourceImports ?? []),
  ])];
  const workspaces = [
    ...(own ? [own] : []),
    ...await loadWorkspaces(repoRoot, workspaceDirs.slice(1)),
  ];
  return {
    config: composeModuleBoundaryConfig(repoRoot, workspaces, { complete: false }),
    workspaceDirs,
  };
}

function containingWorkspaceDir(repoRoot: string, cwd: string): string | null {
  const relative = path.relative(path.resolve(repoRoot), path.resolve(cwd)).split(path.sep).join('/');
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  const dirs = listWorkspaceDirs(repoRoot);
  return dirs.find((dir) => relative === dir || relative.startsWith(`${dir}/`)) ?? null;
}

/**
 * Workspace dependencies resolve through the workspace's own node_modules
 * links, so lint reads no package.json outside its dependency closure.
 */
function directWorkspaceDependencyDirs(repoRoot: string, workspaceDir: string): string[] {
  const packageJson = JSON.parse(
    readFileSync(path.join(repoRoot, workspaceDir, 'package.json'), 'utf8'),
  ) as Record<string, unknown>;
  const names = new Set<string>();
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    const dependencies = packageJson[field];
    if (!dependencies || typeof dependencies !== 'object') continue;
    for (const [name, version] of Object.entries(dependencies as Record<string, unknown>)) {
      if (typeof version === 'string' && version.startsWith('workspace:')) names.add(name);
    }
  }
  const realRoot = realpathSync.native(path.resolve(repoRoot));
  return [...names].sort().map((name) => {
    const link = path.join(repoRoot, workspaceDir, 'node_modules', ...name.split('/'));
    if (!existsSync(link)) {
      throw new Error(`${workspaceDir} declares ${name} but it is not installed; run pnpm install.`);
    }
    return path.relative(realRoot, realpathSync.native(link)).split(path.sep).join('/');
  });
}

async function loadWorkspaces(
  repoRoot: string,
  workspaceDirs: readonly string[],
): Promise<LoadedWorkspace[]> {
  const loaded: LoadedWorkspace[] = [];
  for (const dir of workspaceDirs) {
    const file = path.join(repoRoot, dir, workspaceBoundaryFile);
    if (!existsSync(file)) continue;
    const module = await import(pathToFileURL(file).href) as { default?: WorkspaceBoundaries };
    if (!module.default || typeof module.default !== 'object') {
      throw new Error(`${dir}/${workspaceBoundaryFile} must default-export its workspace boundaries.`);
    }
    loaded.push({ dir, boundaries: module.default });
  }
  return loaded;
}

function composeModuleBoundaryConfig(
  repoRoot: string,
  workspaces: readonly LoadedWorkspace[],
  { complete }: { complete: boolean },
): ModuleBoundaryConfig {
  const publicEntries: PublicEntryDefinition[] = [];
  const privateAreas: PrivateAreaDefinition[] = [];
  const testSupportEntries: TestSupportEntryDefinition[] = [];
  const allowedEntryEdges: AllowedEntryEdge[] = [];
  const srcTopLevelRoots: string[] = [];
  const strictSourceRoots: string[] = [];
  const retiredSourceRoots: string[] = [];
  const acyclicModuleRoots: string[] = [];
  const familyTargets = new Map<string, { owner: string; targetIds: readonly string[] }>();
  const familySources = new Map<string, string[]>();
  const exclusiveFamilies = new Set<string>();
  const familyForbiddenImports = new Map<string, readonly string[]>();
  const forbiddenImports: ForbiddenImport[] = [];
  const entryClosures: EntryClosure[] = [];
  const areaOwners = new Map<string, string>();

  for (const { dir, boundaries } of workspaces) {
    const owned = (value: string, field: string): string => {
      if (value !== dir && !value.startsWith(`${dir}/`)) {
        throw new Error(`${dir}/${workspaceBoundaryFile} ${field} ${value} is outside the workspace.`);
      }
      return value;
    };
    const workspaceEntries = [
      ...(boundaries.packageEntries ? derivePackageEntries(repoRoot, dir, boundaries.packageEntries) : []),
      ...deriveAppEntries(
        repoRoot,
        boundaries.entries ?? [],
        (boundaries.privateAreas ?? []).map(({ sourceRoot }) => sourceRoot),
      ),
    ];
    for (const entry of workspaceEntries) {
      owned(entry.sourceRoot, 'entry source root');
      owned(entry.entryFile, 'entry file');
      for (const additional of entry.additionalEntries ?? []) owned(additional.entryFile, 'entry file');
      publicEntries.push(entry);
      areaOwners.set(entry.id, dir);
    }
    for (const area of boundaries.privateAreas ?? []) {
      privateAreas.push({ ...area, sourceRoot: owned(area.sourceRoot, 'private area') });
      areaOwners.set(area.id, dir);
    }
    for (const entry of boundaries.testSupportEntries ?? []) {
      owned(entry.entryFile, 'test support entry');
      testSupportEntries.push({
        id: entry.id,
        entryFile: entry.entryFile,
        importPath: entry.importPath ?? appImportPath(repoRoot, entry.entryFile),
      });
    }
    srcTopLevelRoots.push(...(boundaries.srcTopLevelRoots ?? []).map((root) => owned(root, 'src root')));
    strictSourceRoots.push(...(boundaries.strictSourceRoots ?? []).map((root) => owned(root, 'strict root')));
    retiredSourceRoots.push(...(boundaries.retiredSourceRoots ?? []).map((root) => owned(root, 'retired root')));
    acyclicModuleRoots.push(...(boundaries.acyclicModuleRoots ?? []).map((root) => owned(root, 'acyclic root')));
    for (const [familyId, targetIds] of Object.entries(boundaries.entryFamilyTargets ?? {})) {
      const existing = familyTargets.get(familyId);
      if (existing) {
        throw new Error(`Entry family ${familyId} has targets in both ${existing.owner} and ${dir}.`);
      }
      familyTargets.set(familyId, { owner: dir, targetIds });
    }
    const ownedFamily = (familyId: string, field: string): string => {
      if (!Object.hasOwn(boundaries.entryFamilyTargets ?? {}, familyId)) {
        throw new Error(`${dir}/${workspaceBoundaryFile} ${field} ${familyId} is not a family whose targets the workspace owns.`);
      }
      return familyId;
    };
    for (const familyId of boundaries.exclusiveEntryFamilies ?? []) {
      exclusiveFamilies.add(ownedFamily(familyId, 'exclusive family'));
    }
    for (const packageName of boundaries.forbiddenImports?.workspace ?? []) {
      forbiddenImports.push({ sourceRoot: dir, packageName, declaredBy: dir });
    }
    for (const [familyId, packageNames] of Object.entries(boundaries.forbiddenImports?.families ?? {})) {
      familyForbiddenImports.set(ownedFamily(familyId, 'forbidden-import family'), packageNames);
    }
  }

  // Edges and memberships start from the registering workspace's own areas.
  const ownArea = (dir: string, id: string, field: string): string => {
    if (areaOwners.get(id) !== dir) {
      throw new Error(`${dir}/${workspaceBoundaryFile} ${field} ${id} is not an area of the workspace.`);
    }
    return id;
  };
  for (const { dir, boundaries } of workspaces) {
    for (const [from, targets] of Object.entries(boundaries.allowedEdges ?? {})) {
      ownArea(dir, from, 'edge source');
      for (const to of targets) allowedEntryEdges.push({ from, to });
    }
    for (const [familyId, sourceIds] of Object.entries(boundaries.entryFamilies ?? {})) {
      const members = familySources.get(familyId) ?? [];
      members.push(...sourceIds.map((id) => ownArea(dir, id, `${familyId} member`)));
      familySources.set(familyId, members);
    }
    for (const closure of boundaries.entryClosures ?? []) {
      const entryId = ownArea(dir, closure.entry, 'entry closure');
      const entry = publicEntries.find(({ id }) => id === entryId);
      if (!entry) {
        throw new Error(`${dir}/${workspaceBoundaryFile} entry closure ${closure.entry} is not a public entry.`);
      }
      const entryPaths = [
        { importPath: entry.importPath, entryFile: entry.entryFile },
        ...(entry.additionalEntries ?? []),
      ];
      const selected = closure.importPaths === undefined
        ? entryPaths
        : closure.importPaths.map((importPath) => {
          const match = entryPaths.find((candidate) => candidate.importPath === importPath);
          if (!match) {
            throw new Error(`${dir}/${workspaceBoundaryFile} entry closure ${closure.entry} has no import path ${importPath}.`);
          }
          return match;
        });
      entryClosures.push({
        entryId: entry.id,
        entryFiles: selected.map(({ entryFile }) => entryFile),
        allowedRoots: closure.allowedRoots,
        forbiddenPackages: closure.forbiddenPackages ?? [],
        declaredBy: dir,
      });
    }
  }

  const registeredAreas: RegisteredAreas = { publicEntries, privateAreas };
  const select = (predicate: EntryPredicate): string[] => {
    if (complete) return selectEntryIds(registeredAreas, predicate);
    try {
      return selectEntryIds(registeredAreas, predicate);
    } catch {
      // A scoped registry may not contain the family's sources or targets.
      return [];
    }
  };
  const allowedEntryFamilies: AllowedEntryFamily[] = predicateFamilies.map((family) => ({
    id: family.id,
    sourceIds: select(family.sources),
    targetIds: select(family.targets),
  }));
  for (const [familyId, { targetIds }] of familyTargets) {
    allowedEntryFamilies.push({
      id: familyId,
      sourceIds: familySources.get(familyId) ?? [],
      targetIds,
      ...(exclusiveFamilies.has(familyId) ? { exclusive: true as const } : {}),
    });
  }
  const areaRoots = new Map([...publicEntries, ...privateAreas].map((area) => [area.id, area.sourceRoot]));
  for (const [familyId, packageNames] of familyForbiddenImports) {
    for (const memberId of familySources.get(familyId) ?? []) {
      for (const packageName of packageNames) {
        forbiddenImports.push({
          sourceRoot: areaRoots.get(memberId)!,
          packageName,
          declaredBy: `${familyId} member ${memberId}`,
        });
      }
    }
  }
  for (const familyId of familySources.keys()) {
    if (familyTargets.has(familyId)) continue;
    // The target owner is a dependency whenever a member can import a target.
    if (complete) throw new Error(`Entry family ${familyId} has members but no target owner.`);
  }

  return {
    srcTopLevelRoots,
    strictSourceRoots,
    retiredSourceRoots,
    acyclicModuleRoots,
    publicEntries,
    privateAreas,
    testSupportEntries,
    allowedEntryEdges,
    allowedEntryFamilies,
    forbiddenImports,
    entryClosures,
  };
}
