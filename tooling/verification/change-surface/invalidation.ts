import path from 'node:path';
import type { ChangedFile } from './classify.ts';
import {
  isTransitInput,
  rootTransitInputs,
  workspaceTransitInputs,
  type TransitInputs,
} from './transit-inputs.ts';

/**
 * The workspace dependency graph that Turbo's task cache follows. `typecheck`,
 * `lint` and `test:unit` depend on `transit`, which depends on `^transit`, so a
 * change to a workspace reruns those tasks in it and, when the change touches
 * its `transit` inputs, in every workspace that depends on it, directly or
 * transitively, through any package.json dependency kind. Workspaces are
 * project-relative directories.
 */
export type WorkspaceGraph = {
  /** Sorted. */
  workspaces: readonly string[];
  dependencies: ReadonlyMap<string, ReadonlySet<string>>;
  dependents: ReadonlyMap<string, ReadonlySet<string>>;
  /**
   * The workspace's test files, at least 1 because its typecheck and lint
   * rerun even without tests: a proxy for the cost of invalidating it.
   */
  testWeights: ReadonlyMap<string, number>;
  /** Paths owned by another workspace than their directory's; the first match wins. */
  relocations: readonly Readonly<{ pattern: string; workspace: string }>[];
  /** Each workspace's `transit` inputs, from the root and workspace turbo.json files. */
  transitInputs: ReadonlyMap<string, TransitInputs>;
};

/** A workspace's package.json text and its turbo.json text, null without one. */
type WorkspaceSource = Readonly<{ dir: string; manifest: string; turbo: string | null }>;

/**
 * A proposed or just-made graph change, applied in this key order. Workspaces
 * are directories and patterns are `path.matchesGlob` globs over
 * project-relative paths.
 */
export type GraphEdits = {
  /** New workspaces, without dependencies. */
  create: readonly string[];
  /** Dependencies to remove, keyed by the dependent workspace. */
  remove: Readonly<Record<string, readonly string[]>>;
  /** Dependencies to add, keyed by the dependent workspace. */
  add: Readonly<Record<string, readonly string[]>>;
  /**
   * Historical paths counted against another workspace, such as code a step
   * moves, keyed by pattern. Test files under them move their weight too.
   */
  relocate: Readonly<Record<string, string>>;
};

const noGraphEdits: GraphEdits = { create: [], remove: {}, add: {}, relocate: {} };

export type Invalidation = {
  /** Workspaces that own a changed file. */
  changed: readonly string[];
  /** The changed workspaces with a changed `transit` input, whose dependents rerun too. */
  transitChanged: readonly string[];
  /** The changed workspaces and the transitive dependents of `transitChanged`, heaviest first. */
  invalidated: readonly Readonly<{ workspace: string; testWeight: number }>[];
  /** The invalidated workspaces' test weights, summed. */
  weight: number;
  workspaceCount: number;
  /** Changed files that no workspace owns, such as root configuration and docs. */
  unattributedFiles: number;
};

const testFilePattern = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const dependencyFields = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;
const editKeys = Object.keys(noGraphEdits);

/**
 * Builds the graph from the root turbo.json text, each workspace's sources
 * and the tree's files, which supply the test weights, then applies `edits`.
 * A created workspace has the root's `transit` inputs.
 */
export function buildWorkspaceGraph(
  { rootTurbo, workspaces, files }: Readonly<{
    rootTurbo: string;
    workspaces: readonly WorkspaceSource[];
    files: readonly string[];
  }>,
  edits: GraphEdits = noGraphEdits,
): WorkspaceGraph {
  const parsed = workspaces.map(({ dir, manifest }) => ({ dir, manifest: parseManifest(dir, manifest) }));
  const directories = new Map(parsed.flatMap(({ dir, manifest }) => (
    typeof manifest.name === 'string' ? [[manifest.name, dir] as const] : []
  )));
  const dependencies = new Map(parsed.map(({ dir, manifest }) => [dir, new Set(dependencyFields
    .flatMap((field) => Object.keys(manifest[field] ?? {}))
    .flatMap((name) => directories.get(name) ?? [])
    .filter((dependency) => dependency !== dir))]));
  applyDependencyEdits(dependencies, edits);
  for (const workspace of Object.values(edits.relocate)) requireWorkspace(dependencies, workspace, 'relocate');

  const dependents = new Map([...dependencies.keys()].map((dir) => [dir, new Set<string>()]));
  for (const [dir, required] of dependencies) {
    for (const dependency of required) dependents.get(dependency)!.add(dir);
  }
  const rootInputs = rootTransitInputs(rootTurbo);
  const turboConfigs = new Map(workspaces.map(({ dir, turbo }) => [dir, turbo]));
  const graph: WorkspaceGraph = {
    workspaces: [...dependencies.keys()].sort(),
    dependencies,
    dependents,
    testWeights: new Map(),
    relocations: Object.entries(edits.relocate).map(([pattern, workspace]) => ({ pattern, workspace })),
    transitInputs: new Map([...dependencies.keys()].map((dir) => [
      dir,
      workspaceTransitInputs(rootInputs, dir, turboConfigs.get(dir) ?? null),
    ])),
  };
  const testFiles = new Map<string, number>();
  for (const file of files) {
    if (!testFilePattern.test(file)) continue;
    const owner = ownerOf(graph, file);
    if (owner) testFiles.set(owner, (testFiles.get(owner) ?? 0) + 1);
  }
  return {
    ...graph,
    testWeights: new Map(graph.workspaces.map((dir) => [dir, Math.max(1, testFiles.get(dir) ?? 0)])),
  };
}

type Manifest = { name?: unknown } & Partial<Record<typeof dependencyFields[number], Record<string, unknown>>>;

function parseManifest(dir: string, content: string): Manifest {
  const manifest: unknown = JSON.parse(content);
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) {
    throw new Error(`${dir}/package.json is not a JSON object.`);
  }
  for (const field of dependencyFields) {
    const value = (manifest as Record<string, unknown>)[field];
    if (value !== undefined && (typeof value !== 'object' || value === null || Array.isArray(value))) {
      throw new Error(`${dir}/package.json: ${field} is not an object.`);
    }
  }
  return manifest as Manifest;
}

function applyDependencyEdits(dependencies: Map<string, Set<string>>, edits: GraphEdits): void {
  for (const dir of edits.create) {
    if (dependencies.has(dir)) throw new Error(`create: ${dir} is already a workspace.`);
    dependencies.set(dir, new Set());
  }
  for (const [dependent, removed] of Object.entries(edits.remove)) {
    const required = requireWorkspace(dependencies, dependent, 'remove');
    for (const dependency of removed) {
      if (!required.delete(dependency)) throw new Error(`remove: ${dependent} does not depend on ${dependency}.`);
    }
  }
  for (const [dependent, added] of Object.entries(edits.add)) {
    const required = requireWorkspace(dependencies, dependent, 'add');
    for (const dependency of added) {
      requireWorkspace(dependencies, dependency, 'add');
      if (dependency === dependent) throw new Error(`add: ${dependent} cannot depend on itself.`);
      if (required.has(dependency)) throw new Error(`add: ${dependent} already depends on ${dependency}.`);
      required.add(dependency);
    }
  }
}

function requireWorkspace(dependencies: Map<string, Set<string>>, dir: string, edit: string): Set<string> {
  const required = dependencies.get(dir);
  if (!required) throw new Error(`${edit}: ${dir} is not a workspace.`);
  return required;
}

/** Reads an edits file; every key is optional and unknown keys are errors. */
export function parseGraphEdits(text: string, source: string): GraphEdits {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value)) throw new Error(`${source} must hold a JSON object.`);
  const unknown = Object.keys(value).filter((key) => !editKeys.includes(key));
  if (unknown.length > 0) throw new Error(`${source}: unknown keys ${unknown.join(', ')}; expected ${editKeys.join(', ')}.`);
  return {
    create: stringList(value.create ?? [], `${source}: create`),
    remove: dependencyLists(value.remove ?? {}, `${source}: remove`),
    add: dependencyLists(value.add ?? {}, `${source}: add`),
    relocate: Object.fromEntries(Object.entries(record(value.relocate ?? {}, `${source}: relocate`))
      .map(([pattern, workspace]) => {
        if (typeof workspace !== 'string') throw new Error(`${source}: relocate ${pattern} must name a workspace.`);
        return [pattern, workspace];
      })),
  };
}

function dependencyLists(value: unknown, context: string): Record<string, string[]> {
  return Object.fromEntries(Object.entries(record(value, context))
    .map(([dependent, list]) => [dependent, stringList(list, `${context} ${dependent}`)]));
}

function record(value: unknown, context: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${context} must be an object.`);
  return value;
}

function stringList(value: unknown, context: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new Error(`${context} must be a list of strings.`);
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The workspace that owns a path: a relocation, else the innermost workspace directory. */
export function ownerOf(graph: WorkspaceGraph, filePath: string): string | null {
  const relocation = graph.relocations.find(({ pattern }) => path.posix.matchesGlob(filePath, pattern));
  return relocation?.workspace ?? workspaceDirectoryOf(graph, filePath);
}

function workspaceDirectoryOf(graph: WorkspaceGraph, filePath: string): string | null {
  for (let end = filePath.lastIndexOf('/'); end > 0; end = filePath.lastIndexOf('/', end - 1)) {
    const dir = filePath.slice(0, end);
    if (graph.dependencies.has(dir)) return dir;
  }
  return null;
}

/**
 * Whether a path is a `transit` input of its owner. It is matched against the
 * owner's inputs at its place in the workspace directory that holds it, so a
 * relocated test stays a test; a relocated path outside every workspace
 * directory counts as an input.
 */
function isOwnTransitInput(graph: WorkspaceGraph, owner: string, filePath: string): boolean {
  const dir = workspaceDirectoryOf(graph, filePath);
  return dir === null || isTransitInput(graph.transitInputs.get(owner)!, filePath.slice(dir.length + 1));
}

/**
 * The workspaces a change invalidates. A renamed file changes both its old
 * and its new owner. A file reaches its owner's dependents only when it is a
 * `transit` input of the owner.
 */
export function invalidationOf(graph: WorkspaceGraph, files: readonly ChangedFile[]): Invalidation {
  const changed = new Set<string>();
  const transitChanged = new Set<string>();
  let unattributedFiles = 0;
  for (const file of files) {
    let attributed = false;
    for (const filePath of file.previousPath ? [file.previousPath, file.path] : [file.path]) {
      const owner = ownerOf(graph, filePath);
      if (!owner) continue;
      attributed = true;
      changed.add(owner);
      if (isOwnTransitInput(graph, owner, filePath)) transitChanged.add(owner);
    }
    if (!attributed) unattributedFiles += 1;
  }
  const invalidated = [...new Set([...changed, ...dependentClosure(graph, transitChanged)])]
    .map((workspace) => ({ workspace, testWeight: graph.testWeights.get(workspace)! }))
    .sort((left, right) => right.testWeight - left.testWeight || left.workspace.localeCompare(right.workspace));
  return {
    changed: [...changed].sort(),
    transitChanged: [...transitChanged].sort(),
    invalidated,
    weight: invalidated.reduce((sum, { testWeight }) => sum + testWeight, 0),
    workspaceCount: graph.workspaces.length,
    unattributedFiles,
  };
}

/** How many workspaces depend on each workspace, directly or transitively. */
export function transitiveDependentCounts(graph: WorkspaceGraph): Map<string, number> {
  return new Map(graph.workspaces.map((dir) => [dir, dependentClosure(graph, [dir]).size - 1]));
}

function dependentClosure(graph: WorkspaceGraph, start: Iterable<string>): Set<string> {
  const seen = new Set<string>();
  const pending = [...start];
  while (pending.length > 0) {
    const dir = pending.pop()!;
    if (seen.has(dir)) continue;
    seen.add(dir);
    pending.push(...graph.dependents.get(dir) ?? []);
  }
  return seen;
}
