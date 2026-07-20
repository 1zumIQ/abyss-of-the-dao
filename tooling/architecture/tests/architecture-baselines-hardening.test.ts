import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cssSemanticContract,
  discoverGlobalCssContract,
  discoverGlobalCssComposition,
  extractCssContractBaseline,
} from '../src/css-contract';
import { extractGeneratedTypeScriptManifestContracts } from '../src/generated-catalog';
import { createArchitectureBaselineEnvironment } from '../src/index';
import {
  ARCHITECTURE_BASELINE_DIST_DIR_ENV,
  assertProjectLocalBuildDir,
  withTemporaryNextBuild,
} from '../src/next-build';
import { extractPublicAssetsBaseline } from '../src/public-assets';
import { extractRoutesBaseline } from '../src/routes';
import {
  ARCHITECTURE_BASELINE_FILES,
  compareCodeUnits,
  stableJson,
  toJsonValue,
  updateArchitectureBaselines,
  type ArchitectureBaselines,
} from '../src/shared';
import type { WidgetArtifactBuild } from '../src/widget-artifacts';

describe('architecture baseline runtime hardening', () => {
  let temporaryRoots: string[] = [];

  const isolatedGitEnvironment = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  ) as NodeJS.ProcessEnv;

  afterEach(() => {
    for (const root of temporaryRoots) fs.rmSync(root, { recursive: true, force: true });
    temporaryRoots = [];
  });

  function temporaryRoot(prefix: string): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    temporaryRoots.push(root);
    return root;
  }

  it('uses fixed code-unit ordering instead of locale-sensitive collation', () => {
    expect(['ä', 'a', 'Z'].sort(compareCodeUnits)).toEqual(['Z', 'a', 'ä']);
  });

  it('uses deterministic non-secret runtime values for fresh baseline builds', () => {
    const environment = createArchitectureBaselineEnvironment({
      PATH: '/fixture/bin',
      DAOYUAN_SCRIPTS_ZONE_ENABLED: 'true',
      DAOYUAN_AUTH_SESSION_SECRET: 'real-secret-must-not-leak',
    });

    expect(environment).toMatchObject({
      PATH: '/fixture/bin',
      VERCEL_ENV: 'development',
      DAOYUAN_AUTH_ORIGIN: 'http://127.0.0.1:3000',
      DAOYUAN_ENABLE_AGENT_FRIENDLY: 'true',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false',
      DAOYUAN_SCRIPTS_ZONE_ENABLED: 'false',
      NEXT_PUBLIC_SITE_URL: 'https://architecture-baseline.invalid',
    });
    expect(environment.DAOYUAN_AUTH_SESSION_SECRET).not.toBe('real-secret-must-not-leak');
  });

  it('builds under a reserved project-local distDir and always removes it', async () => {
    const projectRoot = temporaryRoot('architecture-next-build-');
    const observedBuildDirs: string[] = [];
    const result = await withTemporaryNextBuild(
      projectRoot,
      { PRESERVED: 'yes', [ARCHITECTURE_BASELINE_DIST_DIR_ENV]: 'stale' },
      async (buildDir) => {
        expect(fs.existsSync(path.join(projectRoot, buildDir, 'marker'))).toBe(true);
        return 'extracted';
      },
      async (root, buildDir, environment) => {
        observedBuildDirs.push(buildDir);
        expect(environment.PRESERVED).toBe('yes');
        expect(environment[ARCHITECTURE_BASELINE_DIST_DIR_ENV]).toBe(buildDir);
        expect(buildDir).toMatch(/^\.next\/architecture-baseline-/u);
        fs.writeFileSync(path.join(root, buildDir, 'marker'), 'built');
      },
    );

    expect(result).toBe('extracted');
    expect(observedBuildDirs).toHaveLength(1);
    expect(fs.existsSync(path.join(projectRoot, observedBuildDirs[0]!))).toBe(false);
    expect(fs.existsSync(path.join(projectRoot, '.next'))).toBe(false);

    let failedBuildDir = '';
    await expect(withTemporaryNextBuild(
      projectRoot,
      {},
      async () => 'unreachable',
      async (_root, buildDir) => {
        failedBuildDir = buildDir;
        throw new Error('fixture build failed');
      },
    )).rejects.toThrow('fixture build failed');
    expect(fs.existsSync(path.join(projectRoot, failedBuildDir))).toBe(false);
    expect(fs.existsSync(path.join(projectRoot, '.next'))).toBe(false);
    expect(() => assertProjectLocalBuildDir(projectRoot, '../outside')).toThrow(/project root/u);
  });

  it('restores project files that Next may rewrite during a temporary build', async () => {
    const projectRoot = temporaryRoot('architecture-next-config-');
    const tsconfigNext = path.join(projectRoot, 'tsconfig.next.json');
    const nextEnv = path.join(projectRoot, 'next-env.d.ts');
    fs.writeFileSync(tsconfigNext, '{"include":["src"]}\n');
    fs.writeFileSync(nextEnv, '/// original Next types\n');
    const beforeTsconfig = fs.readFileSync(tsconfigNext);
    const beforeNextEnv = fs.readFileSync(nextEnv);

    await withTemporaryNextBuild(
      projectRoot,
      {},
      async () => undefined,
      async (root) => {
        fs.writeFileSync(path.join(root, 'tsconfig.json'), '{"createdBy":"next"}\n');
        fs.writeFileSync(tsconfigNext, '{"include":["random-dist/types"]}\n');
        fs.writeFileSync(nextEnv, '/// rewritten Next types\n');
      },
    );

    expect(fs.existsSync(path.join(projectRoot, 'tsconfig.json'))).toBe(false);
    expect(fs.readFileSync(tsconfigNext)).toEqual(beforeTsconfig);
    expect(fs.readFileSync(nextEnv)).toEqual(beforeNextEnv);

    await expect(withTemporaryNextBuild(
      projectRoot,
      {},
      async () => undefined,
      async () => {
        fs.writeFileSync(tsconfigNext, '{"include":["failed-dist/types"]}\n');
        fs.rmSync(nextEnv);
        throw new Error('fixture build failed after rewriting project files');
      },
    )).rejects.toThrow('fixture build failed after rewriting project files');
    expect(fs.readFileSync(tsconfigNext)).toEqual(beforeTsconfig);
    expect(fs.readFileSync(nextEnv)).toEqual(beforeNextEnv);
  });

  it('snapshots the existing nonignored public tree and overlays temporary outputs', () => {
    const projectRoot = temporaryRoot('architecture-public-worktree-');
    execFileSync('git', ['init', '-q'], { cwd: projectRoot, env: isolatedGitEnvironment });
    fs.mkdirSync(path.join(projectRoot, 'public'), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, '.gitignore'), 'public/ignored.js\n');
    fs.writeFileSync(path.join(projectRoot, 'public', 'tracked.webp'), 'tracked');
    fs.writeFileSync(path.join(projectRoot, 'public', 'deleted.txt'), 'deleted');
    execFileSync('git', ['add', 'public/tracked.webp', 'public/deleted.txt'], {
      cwd: projectRoot,
      env: isolatedGitEnvironment,
    });
    fs.rmSync(path.join(projectRoot, 'public', 'deleted.txt'));
    fs.writeFileSync(path.join(projectRoot, 'public', 'intended.txt'), 'untracked');
    fs.writeFileSync(path.join(projectRoot, 'public', 'ignored.js'), 'ignored');

    const generatedRoot = path.join(projectRoot, 'temporary-data');
    const widgetRoot = path.join(projectRoot, 'temporary-widget');
    fs.mkdirSync(path.join(generatedRoot, 'public'), { recursive: true });
    fs.mkdirSync(path.join(widgetRoot, 'public', 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(generatedRoot, 'public', 'generated.json'), '{}');
    fs.writeFileSync(path.join(widgetRoot, 'public', 'scripts', 'widget.js'), 'export {};');

    const baseline = extractPublicAssetsBaseline(
      projectRoot,
      generatedRoot,
      { outputRoot: widgetRoot } as WidgetArtifactBuild,
    ) as {
      assets: Array<{ urlPath: string; contentType: string; sources: string[] }>;
    };
    const paths = baseline.assets.map((asset) => asset.urlPath);
    expect(paths).toEqual(expect.arrayContaining([
      '/tracked.webp',
      '/intended.txt',
      '/generated.json',
      '/scripts/widget.js',
    ]));
    expect(paths).not.toEqual(expect.arrayContaining(['/deleted.txt', '/ignored.js']));
    expect(baseline.assets.find((asset) => asset.urlPath === '/tracked.webp'))
      .toEqual(expect.objectContaining({ contentType: 'image/webp', sources: ['worktree-public'] }));
  });

  it('normalizes generated loader manifests to logical targets and fingerprints', () => {
    const generatedRoot = temporaryRoot('architecture-generated-contract-');
    fs.writeFileSync(path.join(generatedRoot, 'manifest.ts'), `
      export const datasetCharacterLoaders = {
        v52: { 7: () => import('./v52/characters/7.json') },
      };
      export const datasetLoreIndexLoaders = {
        v52: () => import('./v52/lore/index.json'),
      };
    `);
    fs.writeFileSync(path.join(generatedRoot, 'index-manifest.ts'), `
      export const APPLAUSE_FEATURED_TOP_DATASET_FINGERPRINT = 'abc123' as const;
      export const datasetIndexLoaders = {
        v52: () => import('./v52/index.json'),
      };
    `);

    const contract = extractGeneratedTypeScriptManifestContracts(generatedRoot) as Array<{
      logicalKey: string;
      exports: Array<{
        exportName: string;
        fingerprint?: string;
        mappings?: Array<{ version: string; id?: number; logicalTarget: string }>;
      }>;
      semanticSha256: string;
    }>;
    expect(contract).toEqual(expect.arrayContaining([
      expect.objectContaining({
        logicalKey: 'dataset-loader-manifest',
        exports: expect.arrayContaining([
          expect.objectContaining({
            exportName: 'datasetCharacterLoaders',
            mappings: [expect.objectContaining({
              version: 'v52',
              id: 7,
              logicalTarget: 'dataset:v52:character:7',
            })],
          }),
          expect.objectContaining({
            exportName: 'datasetLoreIndexLoaders',
            mappings: [expect.objectContaining({
              version: 'v52',
              logicalTarget: 'dataset:v52:lore-index',
            })],
          }),
        ]),
      }),
      expect.objectContaining({
        logicalKey: 'dataset-index-loader-manifest',
        exports: expect.arrayContaining([
          expect.objectContaining({
            exportName: 'APPLAUSE_FEATURED_TOP_DATASET_FINGERPRINT',
            fingerprint: 'abc123',
          }),
        ]),
        semanticSha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
      }),
    ]));
    expect(stableJson(contract)).not.toContain("import('./v52");
  });

  it('preserves Vercel response transforms while dropping unrelated route metadata', () => {
    const projectRoot = temporaryRoot('architecture-route-transform-');
    const buildRoot = path.join(projectRoot, '.next');
    fs.mkdirSync(buildRoot, { recursive: true });
    fs.writeFileSync(path.join(projectRoot, 'vercel.json'), JSON.stringify({
      routes: [{
        src: '/v[0-9]+/characters/[^/]+',
        transforms: [{
          type: 'response.headers',
          op: 'append',
          target: { key: 'Vary', futureField: 'preserved' },
          args: 'Accept',
          internal: 'dropped',
        }],
        continue: true,
        regex: 'dropped',
      }],
    }));
    const manifests = writeMinimalNextManifests(buildRoot);
    makeNewerThanInputs(manifests);

    const baseline = extractRoutesBaseline(projectRoot, '.next') as {
      vercelRoutes: Array<Record<string, unknown>>;
    };
    expect(baseline.vercelRoutes).toEqual([{
      continue: true,
      src: '/v[0-9]+/characters/[^/]+',
      transforms: [{
        args: 'Accept',
        op: 'append',
        target: { futureField: 'preserved', key: 'Vary' },
        type: 'response.headers',
      }],
    }]);
  });

  it('persists the ordered CSS import graph and compiled semantics', () => {
    const projectRoot = temporaryRoot('architecture-css-contract-');
    const buildRoot = path.join(projectRoot, '.next');
    fs.mkdirSync(path.join(projectRoot, 'src', 'app'), { recursive: true });
    fs.mkdirSync(path.join(buildRoot, 'server', 'app'), { recursive: true });
    fs.mkdirSync(path.join(buildRoot, 'static', 'css'), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, 'src', 'app', 'layout.tsx'), "import './globals.css';\n");
    fs.writeFileSync(
      path.join(projectRoot, 'src', 'app', 'globals.css'),
      '@import "theme.css";\n@import "../feature.css";\n',
    );
    fs.writeFileSync(path.join(projectRoot, 'src', 'feature.css'), '.source-only { color: red; }');
    fs.writeFileSync(path.join(buildRoot, 'static', 'css', 'compiled.css'), '.compiled { color: blue; }');
    fs.writeFileSync(
      path.join(buildRoot, 'server', 'app', 'page_client-reference-manifest.js'),
      'self.__R={"entryCSSFiles":{'
        + '"[project]/node_modules/example/index.js":[{"path":"static/css/vendor.css","inlined":false}],'
        + '"[project]/apps/wiki/src/app/layout":[{"path":"static/css/compiled.css","inlined":false}]'
        + '}};',
    );
    const manifests = writeMinimalNextManifests(buildRoot);
    makeNewerThanInputs(manifests);

    const baseline = extractCssContractBaseline(projectRoot, '.next') as {
      schemaVersion: number;
      source: Record<string, unknown>;
      compiled: { entrypoints: Array<Record<string, unknown>> };
    };
    expect(baseline.schemaVersion).toBe(2);
    expect(baseline.source).toEqual({
      entry: 'src/app/globals.css',
      orderedImports: [
        { kind: 'external', params: '"theme.css"' },
        {
          kind: 'project',
          params: '"../feature.css"',
          path: 'src/feature.css',
        },
      ],
    });
    expect(baseline.compiled.entrypoints).toEqual([
      { stylesheets: [expect.stringMatching(/^[a-f0-9]{64}$/u)] },
    ]);
    expect(stableJson(baseline)).not.toContain('source-only');
  });

  it('scans consumed workspaces and excludes generated baselines from Tailwind detection', () => {
    const stylesheet = fs.readFileSync(
      path.join(process.cwd(), 'apps', 'wiki', 'src', 'shared', 'styles', 'tailwind.css'),
      'utf8',
    );
    expect(stylesheet).toContain('@source "../../../../../packages/catalog/src";');
    expect(stylesheet).toContain('@source "../../../../../packages/ui/src";');
    expect(stylesheet).toContain('@source not "../../../../../tooling/architecture/baselines";');
  });

  it('enforces one ordered and flat global CSS aggregation graph', () => {
    const root = temporaryRoot('architecture-css-imports-');
    const globals = path.join(root, 'globals.css');
    const foundation = path.join(root, 'foundation.css');
    const animation = path.join(root, 'animation.css');
    fs.writeFileSync(foundation, '.foundation {}\n');
    fs.writeFileSync(animation, '.animation {}\n');
    fs.writeFileSync(
      globals,
      '@import "tailwindcss";\n@import "./foundation.css";\n@import "./animation.css";\n',
    );

    expect(discoverGlobalCssComposition(root, globals)).toEqual({
      entry: 'globals.css',
      orderedImports: [
        { kind: 'external', params: '"tailwindcss"' },
        { kind: 'project', params: '"./foundation.css"', path: 'foundation.css' },
        { kind: 'project', params: '"./animation.css"', path: 'animation.css' },
      ],
    });

    fs.writeFileSync(
      globals,
      '@import "tailwindcss";\n@import "./animation.css";\n@import "./foundation.css";\n',
    );
    expect(discoverGlobalCssComposition(root, globals).orderedImports.slice(1)).toEqual([
      { kind: 'project', params: '"./animation.css"', path: 'animation.css' },
      { kind: 'project', params: '"./foundation.css"', path: 'foundation.css' },
    ]);

    fs.writeFileSync(globals, '@import "./foundation.css";\n@import "./foundation.css";\n');
    expect(() => discoverGlobalCssComposition(root, globals)).toThrow(/Duplicate CSS import/u);

    fs.writeFileSync(foundation, '@import "./animation.css";\n.foundation {}\n');
    fs.writeFileSync(globals, '@import "./foundation.css";\n');
    expect(() => discoverGlobalCssComposition(root, globals)).toThrow(/Nested CSS import/u);

    fs.writeFileSync(globals, '@import "./animation.css";\n.global {}\n');
    expect(() => discoverGlobalCssComposition(root, globals)).toThrow(/only top-level @import/u);

    fs.writeFileSync(globals, '@import "../outside.css";\n');
    expect(() => discoverGlobalCssComposition(root, globals)).toThrow(/inside the project root/u);
  });

  it('normalizes adjacent equivalent at-rule containers without masking semantic changes', () => {
    const grouped = cssSemanticContract(
      '@media (max-width: 45rem) { .gallery { color: red; } .modal { color: blue; } }',
      'grouped.css',
    );
    const split = cssSemanticContract(
      '@media (max-width: 45rem) { .gallery { color: red; } }\n'
      + '@media (max-width: 45rem) { .modal { color: blue; } }',
      'split.css',
    );
    const changedCondition = cssSemanticContract(
      '@media (max-width: 40rem) { .gallery { color: red; } }\n'
      + '@media (max-width: 45rem) { .modal { color: blue; } }',
      'changed-condition.css',
    );
    const changedOrder = cssSemanticContract(
      '@media (max-width: 45rem) { .modal { color: blue; } }\n'
      + '@media (max-width: 45rem) { .gallery { color: red; } }',
      'changed-order.css',
    );

    expect(split.semanticSha256).toBe(grouped.semanticSha256);
    expect(split.counts).toEqual(grouped.counts);
    expect(grouped.counts.media).toBe(1);
    expect(changedCondition.semanticSha256).not.toBe(grouped.semanticSha256);
    expect(changedOrder.semanticSha256).not.toBe(grouped.semanticSha256);
  });

  it('enforces the unique global CSS import and the complete non-module leaf closure', () => {
    const root = temporaryRoot('architecture-css-closure-');
    const appRoot = path.join(root, 'src', 'app');
    const featureRoot = path.join(root, 'src', 'feature');
    fs.mkdirSync(appRoot, { recursive: true });
    fs.mkdirSync(featureRoot, { recursive: true });
    fs.writeFileSync(path.join(appRoot, 'layout.tsx'), "import './globals.css';\n");
    fs.writeFileSync(path.join(appRoot, 'globals.css'), '@import "../feature/feature.css";\n');
    fs.writeFileSync(path.join(featureRoot, 'feature.css'), '.feature {}\n');

    expect(discoverGlobalCssContract(root)).toEqual({
      entry: 'src/app/globals.css',
      orderedImports: [{
        kind: 'project',
        params: '"../feature/feature.css"',
        path: 'src/feature/feature.css',
      }],
    });

    fs.writeFileSync(path.join(featureRoot, 'orphan.css'), '.orphan {}\n');
    expect(() => discoverGlobalCssContract(root)).toThrow(/orphan: src\/feature\/orphan\.css/u);
    fs.rmSync(path.join(featureRoot, 'orphan.css'));

    fs.writeFileSync(path.join(featureRoot, 'rogue.css'), '.rogue {}\n');
    fs.writeFileSync(path.join(featureRoot, 'Feature.tsx'), "import './rogue.css';\nexport function Feature() { return null; }\n");
    expect(() => discoverGlobalCssContract(root)).toThrow(/exactly one global CSS import/u);
    fs.rmSync(path.join(featureRoot, 'Feature.tsx'));
    fs.rmSync(path.join(featureRoot, 'rogue.css'));

    fs.writeFileSync(
      path.join(appRoot, 'layout.tsx'),
      "import './globals.css';\nimport './secondary.css';\n",
    );
    fs.writeFileSync(path.join(appRoot, 'secondary.css'), '.secondary {}\n');
    expect(() => discoverGlobalCssContract(root)).toThrow(/exactly one global CSS import/u);
  });

  it('stages all six baseline files before replacing any accepted file', () => {
    const projectRoot = temporaryRoot('architecture-atomic-update-');
    const initial = sampleBaselines('initial');
    updateArchitectureBaselines(projectRoot, initial);
    const baselineRoot = path.join(projectRoot, 'tooling', 'architecture', 'baselines');
    const before = Object.values(ARCHITECTURE_BASELINE_FILES).map((filename) => (
      fs.readFileSync(path.join(baselineRoot, filename), 'utf8')
    ));
    const invalid = {
      ...sampleBaselines('replacement'),
      cssContract: { invalid: Number.NaN },
    } as unknown as ArchitectureBaselines;

    expect(() => updateArchitectureBaselines(projectRoot, invalid)).toThrow(/non-finite/u);
    const after = Object.values(ARCHITECTURE_BASELINE_FILES).map((filename) => (
      fs.readFileSync(path.join(baselineRoot, filename), 'utf8')
    ));
    expect(after).toEqual(before);
    expect(fs.readdirSync(baselineRoot).filter((name) => name.startsWith('.update-'))).toEqual([]);
  });
});

function writeMinimalNextManifests(buildRoot: string): string[] {
  const files: Record<string, unknown> = {
    BUILD_ID: 'fixture-build-id',
    'app-path-routes-manifest.json': {},
    'routes-manifest.json': { version: 3, headers: [], rewrites: { beforeFiles: [], afterFiles: [], fallback: [] } },
    'prerender-manifest.json': { version: 4, routes: {}, dynamicRoutes: {}, notFoundRoutes: [] },
  };
  return Object.entries(files).map(([filename, value]) => {
    const pathname = path.join(buildRoot, filename);
    fs.writeFileSync(pathname, filename.endsWith('.json') ? JSON.stringify(value) : String(value));
    return pathname;
  });
}

function makeNewerThanInputs(pathnames: string[]): void {
  const future = new Date(Date.now() + 2_000);
  for (const pathname of pathnames) fs.utimesSync(pathname, future, future);
}

function sampleBaselines(value: string): ArchitectureBaselines {
  const baseline = toJsonValue({ value });
  return {
    routes: baseline,
    publicAssets: baseline,
    widgetContract: baseline,
    generatedCatalog: baseline,
    redisScripts: baseline,
    cssContract: baseline,
  };
}
