import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';

import { watches, type WatchPaths } from './watch-paths';

/**
 * The build watch paths a Worker's Workers Builds trigger needs: the Worker's
 * own workspace, every workspace it depends on, directly or not, and the
 * repository files every build reads. A change outside them cannot change
 * what the build deploys, so a trigger that also watches them only starts a
 * new Worker version, with an empty Response Store, for unchanged inputs
 * (#1257). See "Topology and triggers" in
 * docs/architecture/cloudflare-workers-builds-runtime.md.
 */

/** Repository inputs of every build outside the dependency graph: CLI, checks, patches, lockfile and root configuration. */
export const SHARED_BUILD_INPUTS = [
  'tooling/cli/**',
  'tooling/verification/**',
  'patches/**',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'turbo.json',
  'tsconfig.json',
  'eslint.config.mjs',
  '.oxlintrc.json',
] as const;

/** A build installs and may build each workspace dependency with its own dev dependencies. */
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const;

type Manifest = Readonly<{ name?: string } & Partial<Record<(typeof DEPENDENCY_FIELDS)[number], Record<string, string>>>>;

/** The `packages` globs of pnpm-workspace.yaml: a directory, or the children of one (`parent/*`). */
function workspaceGlobs(yaml: string): readonly string[] {
  const globs: string[] = [];
  let inPackages = false;
  for (const line of yaml.split('\n')) {
    if (/^\S/u.test(line)) inPackages = line.trim() === 'packages:';
    else if (inPackages) {
      const glob = /^\s+-\s+['"]?([^'"#\s]+)['"]?\s*$/u.exec(line)?.[1];
      if (glob === undefined) continue;
      if (!/^[\w.-]+(?:\/[\w.-]+)*(?:\/\*)?$/u.test(glob)) throw new Error(`pnpm-workspace.yaml names a workspace glob this reader does not support: ${glob}`);
      globs.push(glob);
    }
  }
  return globs;
}

const readManifest = (repositoryRoot: string, directory: string) => portStep(
  () => readFile(join(repositoryRoot, directory, 'package.json'), 'utf8'),
).pipe(
  Effect.map((text) => JSON.parse(text) as Manifest),
  // A directory without a package.json is no workspace, as pnpm sees it.
  Effect.catchIf((error) => (error as NodeJS.ErrnoException).code === 'ENOENT', () => Effect.succeed(null)),
);

/** Every workspace of the repository by package name. */
const workspaces = Effect.fn('ops-cli.deploy.read-workspaces')(function* (repositoryRoot: string) {
  const yaml = yield* portStep(() => readFile(join(repositoryRoot, 'pnpm-workspace.yaml'), 'utf8'));
  const directories: string[] = [];
  for (const glob of workspaceGlobs(yaml)) {
    if (!glob.endsWith('/*')) {
      directories.push(glob);
      continue;
    }
    const parent = glob.slice(0, -2);
    const entries = yield* portStep(() => readdir(join(repositoryRoot, parent), { withFileTypes: true }));
    directories.push(...entries.filter((entry) => entry.isDirectory()).map((entry) => `${parent}/${entry.name}`));
  }
  const byName = new Map<string, Readonly<{ directory: string; manifest: Manifest }>>();
  for (const directory of directories.sort()) {
    const manifest = yield* readManifest(repositoryRoot, directory);
    if (manifest?.name !== undefined) byName.set(manifest.name, { directory, manifest });
  }
  return byName;
});

/**
 * The watch paths of the Worker built from `workspace` (repository-relative,
 * such as `apps/wiki`), in the rule syntax Workers Builds stores, sorted.
 */
export const deriveWatchPaths = Effect.fn('ops-cli.deploy.derive-watch-paths')(function* (
  repositoryRoot: string,
  workspace: string,
): Effect.fn.Return<WatchPaths, unknown> {
  const all = yield* workspaces(repositoryRoot);
  const root = [...all.values()].find(({ directory }) => directory === workspace);
  if (root === undefined) return yield* Effect.fail(new Error(`${workspace} is no workspace of pnpm-workspace.yaml`));
  const reached = new Set<string>([workspace]);
  const pending = [root.manifest];
  for (let manifest = pending.pop(); manifest !== undefined; manifest = pending.pop()) {
    for (const field of DEPENDENCY_FIELDS) {
      for (const name of Object.keys(manifest[field] ?? {})) {
        const dependency = all.get(name);
        if (dependency === undefined || reached.has(dependency.directory)) continue;
        reached.add(dependency.directory);
        pending.push(dependency.manifest);
      }
    }
  }
  const shared = new Set<string>(SHARED_BUILD_INPUTS);
  const includes = [...reached]
    .filter((directory) => !shared.has(`${directory}/**`))
    .map((directory) => `${directory}/*`);
  return { includes: [...includes, ...SHARED_BUILD_INPUTS].sort(), excludes: [] };
});

/**
 * How a trigger's watch paths differ from the derived ones, by coverage
 * rather than spelling: `packages/*` covers `packages/content/*`.
 */
export type WatchPathDrift = Readonly<{
  /** Derived includes no trigger include covers: a change there would not build the Worker. */
  unwatched: readonly string[];
  /** Trigger excludes that can match a derived include: a change there would not build the Worker either. */
  excluded: readonly string[];
  /** Trigger includes no derived include covers: a change there builds the Worker for nothing it deploys. */
  extra: readonly string[];
}>;

/** The rule's text before its first `*`. */
function literalPrefix(rule: string): string {
  const star = rule.indexOf('*');
  return star === -1 ? rule : rule.slice(0, star);
}

/** A rule whose only wildcards end it: every path that starts with its prefix. */
function isPrefixRule(rule: string): boolean {
  return /^[^*]*\*+$/u.test(rule);
}

/** Whether `outer` matches every path `inner` matches; false when that cannot be shown simply. */
function covers(outer: string, inner: string): boolean {
  if (outer === inner) return true;
  if (!inner.includes('*')) return watches({ includes: [outer], excludes: [] }, inner);
  return isPrefixRule(outer) && isPrefixRule(inner) && literalPrefix(inner).startsWith(literalPrefix(outer));
}

/** Whether two rules can match a common path; true when that cannot be ruled out simply. */
function overlaps(left: string, right: string): boolean {
  if (!left.includes('*')) return watches({ includes: [right], excludes: [] }, left);
  if (!right.includes('*')) return watches({ includes: [left], excludes: [] }, right);
  if (!isPrefixRule(left) || !isPrefixRule(right)) return true;
  const [a, b] = [literalPrefix(left), literalPrefix(right)];
  return a.startsWith(b) || b.startsWith(a);
}

export function watchPathDrift(expected: WatchPaths, trigger: WatchPaths): WatchPathDrift {
  const includes = trigger.includes.length ? trigger.includes : ['*'];
  return {
    unwatched: expected.includes.filter((rule) => !includes.some((outer) => covers(outer, rule))),
    excluded: [...trigger.excludes].filter((rule) => expected.includes.some((input) => overlaps(rule, input))).sort(),
    extra: [...includes].filter((rule) => !expected.includes.some((outer) => covers(outer, rule))).sort(),
  };
}
