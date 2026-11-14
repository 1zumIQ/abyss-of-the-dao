import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { buildWorkspaceGraph } from '../change-surface/invalidation.ts';
import type { ModuleBoundaryConfig } from '../module-boundaries/config.ts';
import {
  listWorkspaceDirs,
  loadModuleBoundaryConfig,
  loadScopedModuleBoundaryConfig,
  workspaceBoundaryFile,
} from '../module-boundaries/workspaces.ts';
import { appImportPath, deriveAppEntries } from '../module-boundaries/app-entries.ts';
import { derivePackageEntries } from '../module-boundaries/package-entries.ts';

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

  it('holds the Tavern Runtime host-operations entry to its kernel without zod', () => {
    expect(full.entryClosures).toContainEqual({
      entryId: 'tavern-runtime.host-operations',
      entryFiles: ['packages/tavern-runtime/src/host-operations/index.ts'],
      allowedRoots: ['packages/tavern-runtime/src/host-operations', 'packages/monitoring/src/failure-limits.ts'],
      forbiddenPackages: ['zod'],
      declaredBy: 'packages/tavern-runtime',
    });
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

describe('workspace dependency closures', () => {
  const manifests = listWorkspaceDirs(repoRoot).map((dir) => ({
    dir,
    manifest: readFileSync(path.join(repoRoot, dir, 'package.json'), 'utf8'),
    turbo: null,
  }));
  // Only the dependency edges matter here, not which files are transit inputs.
  const graph = buildWorkspaceGraph({ rootTurbo: '{}', workspaces: manifests, files: [] });

  it('keeps Domain, Rules, Card Data, Publication and Script Review out of the Wiki closure', () => {
    const dirsByName = new Map(manifests.map(({ dir, manifest }) => [
      (JSON.parse(manifest) as { name?: string }).name,
      dir,
    ]));
    const excludedDirs = WIKI_EXCLUDED_WORKSPACES.map((name) => {
      const dir = dirsByName.get(name);
      expect(dir, `${name} is not a workspace`).toBeDefined();
      return dir!;
    });

    // Breadth first, so each reached workspace keeps a shortest path from the Wiki.
    const paths = new Map([['apps/wiki', ['apps/wiki']]]);
    const pending = ['apps/wiki'];
    for (const dir of pending) {
      for (const dependency of [...graph.dependencies.get(dir)!].sort()) {
        if (paths.has(dependency)) continue;
        paths.set(dependency, [...paths.get(dir)!, dependency]);
        pending.push(dependency);
      }
    }
    const reached = excludedDirs.flatMap((dir) => paths.get(dir)?.join(' -> ') ?? []);
    expect(reached, 'Wiki reaches excluded workspaces through these dependency paths').toEqual([]);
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

  const writeWorkspace = (dir: string, boundaries: string) => {
    fixtureRoot ??= mkdtempSync(path.join(tmpdir(), 'daoyuan-boundaries-'));
    writeFileSync(path.join(fixtureRoot, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
    mkdirSync(path.join(fixtureRoot, dir, 'src'), { recursive: true });
    writeFileSync(path.join(fixtureRoot, dir, 'package.json'), JSON.stringify({
      name: `@fixture/${path.basename(dir)}`,
      exports: { './entry': './src/entry.ts' },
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

  it('rejects an entry closure of a private area', async () => {
    writeWorkspace('packages/a', `{
      privateAreas: [{ id: 'a.kernel', sourceRoot: 'packages/a/src', runtimeKind: 'browser-safe' }],
      entryClosures: [{ entry: 'a.kernel', allowedRoots: ['packages/a/src'] }],
    }`);
    await expect(loadModuleBoundaryConfig(fixtureRoot)).rejects.toThrow(
      'packages/a/module-boundaries.ts entry closure a.kernel is not a public entry.',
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
