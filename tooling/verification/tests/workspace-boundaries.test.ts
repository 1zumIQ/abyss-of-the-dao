import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { buildWorkspaceGraph } from '../change-surface/invalidation.ts';
import type { ModuleBoundaryConfig } from '../module-boundaries/config.ts';
import {
  loadGraphSourceRoots,
  loadModuleBoundaryConfig,
  loadScopedModuleBoundaryConfig,
  workspaceBoundaryFile,
} from '../module-boundaries/workspaces.ts';
import { appImportPath, deriveAppEntries } from '../module-boundaries/app-entries.ts';
import { derivePackageEntries } from '../module-boundaries/package-entries.ts';
import { listWorkspaceDirs } from '../workspace-dirs.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

const areasOf = (config: ModuleBoundaryConfig) => new Map(
  [...config.publicEntries, ...config.privateAreas].map((area) => [area.id, area]),
);

const relationsOf = (config: ModuleBoundaryConfig): Set<string> => {
  const relations = new Set(config.allowedEntryEdges.map(({ from, to }) => `${from} -> ${to}`));
  for (const family of config.allowedEntryFamilies) {
    for (const from of family.sourceIds) {
      for (const to of family.targetIds) relations.add(`${from} -> ${to}`);
    }
  }
  return relations;
};

describe('workspace boundary registries', async () => {
  const full = await loadModuleBoundaryConfig(repoRoot);
  const fullAreas = areasOf(full);
  const fullRelations = relationsOf(full);
  const registeredWorkspaces = listWorkspaceDirs(repoRoot)
    .filter((dir) => existsSync(path.join(repoRoot, dir, workspaceBoundaryFile)));

  it.each(registeredWorkspaces)('gives %s lint the full verdicts for its own imports', async (dir) => {
    const { config, workspaceDirs } = await loadScopedModuleBoundaryConfig(path.join(repoRoot, dir), repoRoot);
    expect(workspaceDirs?.[0]).toBe(dir);
    const scopedAreas = areasOf(config);
    for (const [id, area] of scopedAreas) expect(fullAreas.get(id), id).toEqual(area);

    const ownAreaIds = [...scopedAreas.values()]
      .filter((area) => area.sourceRoot === dir || area.sourceRoot.startsWith(`${dir}/`))
      .map((area) => area.id);
    const scopedRelations = relationsOf(config);
    for (const from of ownAreaIds) {
      for (const to of scopedAreas.keys()) {
        const relation = `${from} -> ${to}`;
        expect(scopedRelations.has(relation), relation).toBe(fullRelations.has(relation));
      }
    }
  });

  it.each(registeredWorkspaces)('makes %s lint depend on the registries of its source imports', async (dir) => {
    const { default: boundaries } = await import(path.join(repoRoot, dir, workspaceBoundaryFile)) as {
      default: { sourceImports?: readonly string[] };
    };
    const turboPath = path.join(repoRoot, dir, 'turbo.json');
    const lintDependencies = existsSync(turboPath)
      ? (JSON.parse(readFileSync(turboPath, 'utf8')) as {
        tasks?: { lint?: { dependsOn?: readonly string[] } };
      }).tasks?.lint?.dependsOn ?? []
      : [];
    for (const imported of boundaries.sourceImports ?? []) {
      const { name } = JSON.parse(readFileSync(path.join(repoRoot, imported, 'package.json'), 'utf8')) as {
        name: string;
      };
      expect(lintDependencies).toContain(`${name}#boundaries`);
    }
  });

  it.each(['packages/editor', 'packages/validation', 'packages/review', 'packages/publication'])(
    'forbids %s to import Script Review',
    (dir) => {
      const forbiddenRoots = (full.forbiddenImports ?? [])
        .filter(({ packageName }) => packageName === '@daoyuan/script-review')
        .map(({ sourceRoot }) => sourceRoot);
      expect(forbiddenRoots.some((root) => root === dir || root.startsWith(`${dir}/`))).toBe(true);
    },
  );

  it('hashes every root the graph validator walks in its Turbo task', async () => {
    const { production, tooling } = await loadGraphSourceRoots(repoRoot);
    const { tasks } = JSON.parse(readFileSync(path.join(repoRoot, 'tooling/verification/turbo.json'), 'utf8')) as {
      tasks: Record<string, { inputs: readonly string[] }>;
    };
    const globs = tasks['validate:module-boundaries']!.inputs
      .filter((input) => input.startsWith('$TURBO_ROOT$/'))
      .map((input) => input.slice('$TURBO_ROOT$/'.length));
    // A walked root that the task does not hash would replay a stale verdict.
    const unhashed = [...production, ...tooling]
      .filter((root) => !globs.some((glob) => path.posix.matchesGlob(`${root}/module.ts`, glob)));
    expect(unhashed).toEqual([]);
  });

  it('holds the Tavern Runtime host-operations entry to its kernel without zod or Effect', () => {
    expect(full.entryClosures).toContainEqual({
      entryId: 'tavern-runtime.host-operations',
      entryFiles: ['packages/tavern-runtime/src/host-operations/index.ts'],
      allowedRoots: [
        'packages/tavern-runtime/src/host-operations',
        'packages/effect-kit/src/timer-port.ts',
        'packages/monitoring/src/failure-facts.ts',
        'packages/monitoring/src/failure-grouping.ts',
        'packages/monitoring/src/failure-limits.ts',
        'packages/schema/src/origin.ts',
      ],
      forbiddenPackages: ['effect', 'zod'],
      declaredBy: 'packages/tavern-runtime',
    });
  });

  it('holds the Tavern bootstrap loader, and only it, of the Tavern Runtime package entry without Effect', () => {
    const loader = full.entryClosures?.find((closure) => (
      closure.entryId === 'tavern-runtime' && closure.forbiddenPackages.includes('effect')
    ));
    expect(loader?.entryFiles).toEqual(['packages/tavern-runtime/src/entrypoint/index.ts']);
    expect(loader?.allowedRoots).not.toContain('packages/tavern-runtime/src/entrypoint/owner-bridge.ts');
    expect(loader?.allowedRoots).not.toContain('packages/tavern-runtime/src/runtime/host.ts');
  });
});

/**
 * Workspaces outside Wiki's dependency closure, transitively over every
 * package.json dependency kind, so that their changes never rerun Wiki's
 * tasks ("Change surface" in docs/architecture/capability-package-boundaries.md).
 */
const WIKI_EXCLUDED_WORKSPACES = [
  '@daoyuan/domain',
  '@daoyuan/rules',
  '@daoyuan/card-data',
  '@daoyuan/publication',
  '@daoyuan/script-review',
] as const;

/**
 * Presentation workspaces, which most design changes edit. A workspace that
 * holds only models, rules, data, persistence or server operations stays
 * outside their dependents, so a view change never reruns its tasks.
 */
const PRESENTATION_WORKSPACES = [
  '@daoyuan/ui',
  '@daoyuan/modal',
  '@daoyuan/term-popover',
  '@daoyuan/release-presentation',
  '@daoyuan/workshop-client',
  '@daoyuan/workshop-administration',
] as const;

const PRESENTATION_FREE_WORKSPACES = [
  '@daoyuan/assets',
  '@daoyuan/auth',
  '@daoyuan/blob',
  '@daoyuan/card-data',
  '@daoyuan/content',
  '@daoyuan/data',
  '@daoyuan/database',
  '@daoyuan/domain',
  '@daoyuan/embed',
  '@daoyuan/publication',
  '@daoyuan/publishing',
  '@daoyuan/rules',
  '@daoyuan/search',
  '@daoyuan/tavern-runtime',
  '@daoyuan/validation',
  '@daoyuan/wiki-authoring',
  '@daoyuan/workshop-governance',
  '@daoyuan/workshop-observability',
] as const;

/**
 * Workspaces that render release content through Release Presentation rather
 * than Registry, so Registry's index, signing and persistence changes never
 * rerun their tasks.
 */
const REGISTRY_FREE_WORKSPACES = [
  '@daoyuan/release-presentation',
  '@daoyuan/review',
  '@daoyuan/script-review',
] as const;

/** Operator tooling: the App manifest contract, the CLI SDK and the CLI. */
const OPERATOR_TOOLING_WORKSPACES = [
  '@daoyuan/app-manifest',
  '@daoyuan/cli',
  '@daoyuan/ops-cli',
] as const;

describe('workspace dependency closures', () => {
  const manifests = listWorkspaceDirs(repoRoot).map((dir) => ({
    dir,
    manifest: readFileSync(path.join(repoRoot, dir, 'package.json'), 'utf8'),
    turbo: null,
  }));
  // Only the dependency edges matter here, not which files are transit inputs.
  const graph = buildWorkspaceGraph({ rootTurbo: '{}', workspaces: manifests, files: [] });
  const dirsByName = new Map(manifests.map(({ dir, manifest }) => [
    (JSON.parse(manifest) as { name?: string }).name,
    dir,
  ]));
  const dirOf = (name: string): string => {
    const dir = dirsByName.get(name);
    expect(dir, `${name} is not a workspace`).toBeDefined();
    return dir!;
  };

  /**
   * The dependency paths from `start` to each excluded workspace it reaches,
   * over every package.json dependency kind. Breadth first, so each path is a
   * shortest one.
   */
  const pathsToExcluded = (start: string, excluded: readonly string[]): string[] => {
    const paths = new Map([[start, [start]]]);
    const pending = [start];
    for (const dir of pending) {
      for (const dependency of [...graph.dependencies.get(dir)!].sort()) {
        if (paths.has(dependency)) continue;
        paths.set(dependency, [...paths.get(dir)!, dependency]);
        pending.push(dependency);
      }
    }
    return excluded.flatMap((name) => paths.get(dirOf(name))?.join(' -> ') ?? []);
  };

  it('keeps Domain, Rules, Card Data, Publication and Script Review out of the Wiki closure', () => {
    expect(
      pathsToExcluded('apps/wiki', WIKI_EXCLUDED_WORKSPACES),
      'Wiki reaches excluded workspaces through these dependency paths',
    ).toEqual([]);
  });

  it.each(PRESENTATION_FREE_WORKSPACES)('keeps presentation workspaces out of the %s closure', (name) => {
    expect(
      pathsToExcluded(dirOf(name), PRESENTATION_WORKSPACES),
      `${name} reaches presentation workspaces through these dependency paths`,
    ).toEqual([]);
  });

  it.each(REGISTRY_FREE_WORKSPACES)('keeps Registry out of the %s closure', (name) => {
    expect(
      pathsToExcluded(dirOf(name), ['@daoyuan/registry']),
      `${name} reaches Registry through these dependency paths`,
    ).toEqual([]);
  });

  it('keeps operator tooling out of every package closure', () => {
    const reached = manifests
      .map(({ dir }) => dir)
      .filter((dir) => dir.startsWith('packages/'))
      .flatMap((dir) => pathsToExcluded(dir, OPERATOR_TOOLING_WORKSPACES));
    expect(reached, 'packages reach operator tooling through these dependency paths').toEqual([]);
  });

  it('gives Verification no dependents, so its changes rerun no App or E2E suite', () => {
    expect([...graph.dependents.get('tooling/verification')!]).toEqual([]);
  });
});

describe('workspace boundary ownership', () => {
  let fixtureRoot: string | undefined;
  afterEach(() => {
    if (fixtureRoot) rmSync(fixtureRoot, { recursive: true, force: true });
    fixtureRoot = undefined;
  });

  const writeWorkspace = (dir: string, boundaries: string, exports: Readonly<Record<string, string>> = { './entry': './src/entry.ts' }) => {
    fixtureRoot ??= mkdtempSync(path.join(tmpdir(), 'daoyuan-boundaries-'));
    writeFileSync(path.join(fixtureRoot, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
    mkdirSync(path.join(fixtureRoot, dir, 'src'), { recursive: true });
    writeFileSync(path.join(fixtureRoot, dir, 'package.json'), JSON.stringify({
      name: `@fixture/${path.basename(dir)}`,
      exports,
    }));
    writeFileSync(path.join(fixtureRoot, dir, workspaceBoundaryFile), `export default ${boundaries};\n`);
  };

  it('rejects an edge that starts in another workspace', async () => {
    writeWorkspace('packages/a', "{ packageEntries: { runtimeKind: 'browser-safe', grouping: 'file' } }");
    writeWorkspace('packages/b', `{
      packageEntries: { runtimeKind: 'browser-safe', grouping: 'file' },
      allowedEdges: { 'a.entry': ['b.entry'] },
    }`);
    await expect(loadModuleBoundaryConfig(fixtureRoot)).rejects.toThrow(
      'packages/b/module-boundaries.ts edge source a.entry is not an area of the workspace.',
    );
  });

  it('rejects an entry closure of another workspace\'s entry', async () => {
    writeWorkspace('packages/a', "{ packageEntries: { runtimeKind: 'browser-safe', grouping: 'file' } }");
    writeWorkspace('packages/b', `{
      packageEntries: { runtimeKind: 'browser-safe', grouping: 'file' },
      entryClosures: [{ entry: 'a.entry', allowedRoots: ['packages/a/src'] }],
    }`);
    await expect(loadModuleBoundaryConfig(fixtureRoot)).rejects.toThrow(
      'packages/b/module-boundaries.ts entry closure a.entry is not an area of the workspace.',
    );
  });

  it('starts an entry closure at the selected import paths only', async () => {
    writeWorkspace('packages/a', `{
      packageEntries: { runtimeKind: 'browser-safe', grouping: 'package' },
      entryClosures: [{ entry: 'a', importPaths: ['@fixture/a/loader'], allowedRoots: ['packages/a/src/loader.ts'], forbiddenPackages: ['effect'] }],
    }`, { './loader': './src/loader.ts', './controller': './src/controller.ts' });
    const { config } = await loadScopedModuleBoundaryConfig(path.join(fixtureRoot!, 'packages/a'), fixtureRoot);
    expect(config.entryClosures).toEqual([{
      entryId: 'a',
      entryFiles: ['packages/a/src/loader.ts'],
      allowedRoots: ['packages/a/src/loader.ts'],
      forbiddenPackages: ['effect'],
      declaredBy: 'packages/a',
    }]);
  });

  it('rejects an entry closure import path the entry does not have', async () => {
    writeWorkspace('packages/a', `{
      packageEntries: { runtimeKind: 'browser-safe', grouping: 'package' },
      entryClosures: [{ entry: 'a', importPaths: ['@fixture/a/missing'], allowedRoots: ['packages/a/src'] }],
    }`, { './loader': './src/loader.ts' });
    await expect(loadModuleBoundaryConfig(fixtureRoot)).rejects.toThrow(
      'packages/a/module-boundaries.ts entry closure a has no import path @fixture/a/missing.',
    );
  });

  it('rejects an entry closure of a private area', async () => {
    writeWorkspace('packages/a', `{
      privateAreas: [{ id: 'a.kernel', sourceRoot: 'packages/a/src', runtimeKind: 'browser-safe' }],
      entryClosures: [{ entry: 'a.kernel', allowedRoots: ['packages/a/src'] }],
    }`);
    await expect(loadModuleBoundaryConfig(fixtureRoot)).rejects.toThrow(
      'packages/a/module-boundaries.ts entry closure a.kernel is not a public entry.',
    );
  });

  it('walks each workspace\'s src and additional roots', async () => {
    writeWorkspace('packages/a', "{ additionalSourceRoots: ['packages/a/src/features', 'packages/a/generated'] }");
    mkdirSync(path.join(fixtureRoot!, 'packages/a/src/features'), { recursive: true });
    mkdirSync(path.join(fixtureRoot!, 'packages/a/generated'));
    writeWorkspace('packages/b', "{ additionalSourceRoots: ['packages/b/tooling'] }");
    mkdirSync(path.join(fixtureRoot!, 'packages/b/tooling'));
    // A root inside another root is walked with it.
    await expect(loadGraphSourceRoots(fixtureRoot)).resolves.toEqual({
      production: ['packages/a/src', 'packages/a/generated', 'packages/b/src', 'packages/b/tooling'],
      tooling: [],
    });
  });

  it('rejects an additional source root outside its workspace', async () => {
    writeWorkspace('packages/a', "{ additionalSourceRoots: ['packages/b/tooling'] }");
    await expect(loadGraphSourceRoots(fixtureRoot)).rejects.toThrow(
      'packages/a/module-boundaries.ts additional source root packages/b/tooling is outside the workspace.',
    );
  });

  it('rejects an additional source root that does not exist', async () => {
    writeWorkspace('packages/a', "{ additionalSourceRoots: ['packages/a/tooling'] }");
    await expect(loadGraphSourceRoots(fixtureRoot)).rejects.toThrow(
      'packages/a/module-boundaries.ts additional source root packages/a/tooling does not exist.',
    );
  });

  it('rejects an area outside its workspace', async () => {
    writeWorkspace('packages/a', `{
      privateAreas: [{ id: 'a.other', sourceRoot: 'packages/b/src', runtimeKind: 'browser-safe' }],
    }`);
    await expect(loadModuleBoundaryConfig(fixtureRoot)).rejects.toThrow(
      'packages/a/module-boundaries.ts private area packages/b/src is outside the workspace.',
    );
  });
});

describe('package entry derivation', () => {
  let fixtureRoot: string | undefined;
  afterEach(() => {
    if (fixtureRoot) rmSync(fixtureRoot, { recursive: true, force: true });
    fixtureRoot = undefined;
  });

  it('registers a single-file entry apart from its package entry', () => {
    fixtureRoot = mkdtempSync(path.join(tmpdir(), 'daoyuan-entries-'));
    mkdirSync(path.join(fixtureRoot, 'packages/a'), { recursive: true });
    writeFileSync(path.join(fixtureRoot, 'packages/a/package.json'), JSON.stringify({
      name: '@fixture/a',
      exports: {
        './entry': './src/entry.ts',
        './runtime': './src/runtime/index.ts',
        './kernel': './src/kernel/index.ts',
      },
    }));

    const entries = derivePackageEntries(fixtureRoot, 'packages/a', {
      runtimeKind: 'widget',
      grouping: 'package',
      singleFileEntries: ['./kernel'],
    });

    expect(entries).toEqual([
      expect.objectContaining({
        id: 'a',
        sourceRoot: 'packages/a/src',
        importPath: '@fixture/a/entry',
        additionalEntries: [{ entryFile: 'packages/a/src/runtime/index.ts', importPath: '@fixture/a/runtime' }],
      }),
      expect.objectContaining({
        id: 'a.kernel',
        sourceRoot: 'packages/a/src/kernel/index.ts',
        entryFile: 'packages/a/src/kernel/index.ts',
        importPath: '@fixture/a/kernel',
      }),
    ]);
  });
});

describe('App entry derivation', () => {
  let fixtureRoot: string | undefined;
  afterEach(() => {
    if (fixtureRoot) rmSync(fixtureRoot, { recursive: true, force: true });
    fixtureRoot = undefined;
  });

  const writeApp = (imports: Record<string, unknown>) => {
    fixtureRoot = mkdtempSync(path.join(tmpdir(), 'daoyuan-app-entries-'));
    mkdirSync(path.join(fixtureRoot, 'apps/app'), { recursive: true });
    writeFileSync(path.join(fixtureRoot, 'apps/app/package.json'), JSON.stringify({ name: '@fixture/app', imports }));
    return fixtureRoot;
  };
  const providers = 'apps/app/src/platform/providers';

  it('takes an area\'s entries from the imports keys that target it under the deployed conditions', () => {
    const root = writeApp({
      '#app/provider/*': './src/platform/providers/cloudflare/*.ts',
      '#app/provider/queue': {
        'cloudflare-development': './src/platform/providers/cloudflare/development/queue.ts',
        default: './src/platform/providers/cloudflare/queue.ts',
      },
      '#app/provider/database': {
        'app-node': './tooling/database.ts',
        default: './src/platform/providers/cloudflare/database.ts',
      },
      '#app/provider/image': './src/platform/providers/client/image.ts',
      '#app/provider/legacy/*': null,
    });

    const entries = deriveAppEntries(root, [
      { id: 'app.providers.server', sourceRoot: providers, runtimeKind: 'server', entriesFromImports: true },
      { id: 'app.providers.client', sourceRoot: `${providers}/client`, runtimeKind: 'client', entriesFromImports: true },
      { id: 'app.notices', entryFile: `${providers}/cloudflare/notices.ts`, runtimeKind: 'server', singleFile: true },
    ], []);

    expect(entries).toEqual([
      {
        id: 'app.providers.server',
        sourceRoot: providers,
        entryFile: `${providers}/cloudflare/*.ts`,
        importPath: '#app/provider/*',
        additionalEntries: [
          { entryFile: `${providers}/cloudflare/queue.ts`, importPath: '#app/provider/queue' },
          { entryFile: `${providers}/cloudflare/database.ts`, importPath: '#app/provider/database' },
        ],
        runtimeKind: 'server',
      },
      {
        id: 'app.providers.client',
        sourceRoot: `${providers}/client`,
        entryFile: `${providers}/client/image.ts`,
        importPath: '#app/provider/image',
        runtimeKind: 'client',
      },
      {
        id: 'app.notices',
        sourceRoot: `${providers}/cloudflare/notices.ts`,
        entryFile: `${providers}/cloudflare/notices.ts`,
        importPath: '#app/provider/notices',
        runtimeKind: 'server',
      },
    ]);
    expect(appImportPath(root, `${providers}/cloudflare/workflows/run.ts`)).toBe('#app/provider/workflows/run');
    expect(appImportPath(root, `${providers}/cloudflare/queue.ts`)).toBe('#app/provider/queue');
    expect(appImportPath(root, `${providers}/cloudflare/development/queue.ts`))
      .toBe('#app/provider/development/queue');
    // A more specific null pattern excludes what the wider pattern would expose.
    expect(appImportPath(root, `${providers}/cloudflare/legacy/old.ts`))
      .toBe('@/platform/providers/cloudflare/legacy/old');
  });

  it('rejects an imports-derived area that no key targets and a file several keys reach', () => {
    const root = writeApp({
      '#app/first': './src/platform/shared.ts',
      '#app/second': './src/platform/shared.ts',
    });
    expect(() => deriveAppEntries(root, [
      { id: 'app.providers', sourceRoot: providers, runtimeKind: 'server', entriesFromImports: true },
    ], [])).toThrow(`No imports key of apps/app targets app.providers (${providers}).`);
    expect(() => appImportPath(root, 'apps/app/src/platform/shared.ts')).toThrow(
      'apps/app/src/platform/shared.ts is the target of several imports keys: #app/first, #app/second.',
    );
  });
});

describe('workspace dependency versions', () => {
  it('takes every external dependency version from the root pnpm catalog', () => {
    const pinned = ['.', ...listWorkspaceDirs(repoRoot)].flatMap((dir) => {
      const manifest = JSON.parse(readFileSync(path.join(repoRoot, dir, 'package.json'), 'utf8')) as
        Partial<Record<'dependencies' | 'devDependencies' | 'peerDependencies' | 'optionalDependencies', Record<string, string>>>;
      return (['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const)
        .flatMap((field) => Object.entries(manifest[field] ?? {}))
        .filter(([, version]) => version !== 'catalog:' && !version.startsWith('workspace:'))
        .map(([name, version]) => `${dir}/package.json ${name}@${version}`);
    });

    expect(pinned).toEqual([]);
  });
});
