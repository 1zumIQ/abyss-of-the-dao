import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ScriptReleaseManifest } from '../../../apps/scripts/tooling/build-script-assets';
import {
  LATEST_CACHE_CONTROL,
  SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
  encodeScriptReleaseManifest,
} from '../../../apps/scripts/tooling/script-release-manifest';
import { cssSemanticContract, discoverGlobalCssEntry } from '../src/css-contract';
import {
  generatedCatalogLogicalKey,
  normalizeGeneratedCatalogValue,
} from '../src/generated-catalog';
import { parseArchitectureBaselineArgs } from '../src/index';
import { extractPublicAssetsBaseline } from '../src/public-assets';
import { extractRedisScriptsBaseline } from '../src/redis-scripts';
import { assertFreshNextBuild, extractRoutesBaseline } from '../src/routes';
import {
  ARCHITECTURE_BASELINE_FILES,
  compareArchitectureBaselines,
  stableJson,
  toJsonValue,
  updateArchitectureBaselines,
  type ArchitectureBaselines,
} from '../src/shared';
import { extractWidgetContractBaseline } from '../src/widget-contract';
import type { WidgetArtifactBuild } from '../src/widget-artifacts';

describe('architecture baseline verification', () => {
  let temporaryRoots: string[] = [];

  afterEach(() => {
    for (const root of temporaryRoots) fs.rmSync(root, { recursive: true, force: true });
    temporaryRoots = [];
  });

  function temporaryRoot(prefix: string): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    temporaryRoots.push(root);
    return root;
  }

  it('serializes objects deterministically while preserving array order', () => {
    expect(stableJson({ z: 1, a: { y: 2, x: [3, 1] } })).toBe(
      '{\n  "a": {\n    "x": [\n      3,\n      1\n    ],\n    "y": 2\n  },\n  "z": 1\n}\n',
    );
  });

  it('writes only through the explicit update path and reports path-only differences', () => {
    const projectRoot = temporaryRoot('architecture-baselines-compare-');
    const actual = sampleBaselines('current');
    expect(() => compareArchitectureBaselines(projectRoot, actual)).toThrow(/missing/);
    expect(fs.existsSync(path.join(projectRoot, 'tooling'))).toBe(false);

    updateArchitectureBaselines(projectRoot, actual);
    expect(() => compareArchitectureBaselines(projectRoot, actual)).not.toThrow();

    const changed = sampleBaselines('changed');
    expect(() => compareArchitectureBaselines(projectRoot, changed)).toThrow(/differs at \$\.value/);
    expect(Object.values(ARCHITECTURE_BASELINE_FILES).every((filename) => (
      fs.existsSync(path.join(projectRoot, 'tooling', 'architecture', 'baselines', filename))
    ))).toBe(true);
  });

  it('parses compare/update CLI arguments without making update implicit', () => {
    expect(parseArchitectureBaselineArgs([])).toEqual({ update: false, help: false });
    expect(parseArchitectureBaselineArgs(['--build-dir', 'out', '--update'])).toEqual({
      update: true,
      buildDir: 'out',
      help: false,
    });
    expect(() => parseArchitectureBaselineArgs(['--write'])).toThrow(/Unknown/);
  });

  it('recursively removes generatedAt and maps generated files to stable logical keys', () => {
    expect(normalizeGeneratedCatalogValue({
      generatedAt: 'outer',
      rows: [{ id: 1, generatedAt: 'inner' }],
    })).toEqual({ rows: [{ id: 1 }] });
    const root = '/tmp/generated-root';
    expect(generatedCatalogLogicalKey(root, `${root}/src/generated/catalog/v52/characters/17.json`))
      .toBe('dataset:v52:character:17');
    expect(generatedCatalogLogicalKey(root, `${root}/src/generated/catalog/v52/lore/index.json`))
      .toBe('dataset:v52:lore-index');
  });

  it('hashes all exact rendered Redis Lua sources instead of templates or wrappers', () => {
    const baseline = extractRedisScriptsBaseline() as {
      scripts: Array<{ logicalKey: string; byteLength: number; sha256: string }>;
    };
    expect(baseline.scripts.map((script) => script.logicalKey)).toEqual([
      'applause:quota',
      'applause:write',
      'fixture:legacy-three-key-write',
    ]);
    expect(baseline.scripts.every((script) => script.byteLength > 0 && /^[a-f0-9]{64}$/.test(script.sha256)))
      .toBe(true);
  });

  it('discovers the current layout CSS import and normalizes its ordered AST', () => {
    const wikiRoot = path.join(process.cwd(), 'apps/wiki');
    expect(discoverGlobalCssEntry(wikiRoot)).toBe(path.join(wikiRoot, 'src', 'app', 'globals.css'));
    const contract = cssSemanticContract(
      '@import "first";\n@import "second";\n@media (width > 1rem) { .a,  .b { color:  red; color: blue !important; } }',
      'fixture.css',
    );
    expect(contract.orderedImports).toEqual(['"first"', '"second"']);
    expect(contract.counts).toEqual({ rules: 1, declarations: 2, media: 1, layers: 0, keyframes: 0 });
    expect(stableJson(contract.ast)).toContain('"important": true');
    expect(stableJson(contract.ast)).toContain('"selector": ".a, .b"');
  });

  it('rejects stale builds and extracts only normalized Next route behavior', () => {
    const projectRoot = temporaryRoot('architecture-routes-');
    const buildRoot = path.join(projectRoot, '.next');
    fs.mkdirSync(path.join(projectRoot, 'src', 'app', 'api', 'health'), { recursive: true });
    fs.mkdirSync(buildRoot, { recursive: true });
    fs.writeFileSync(path.join(projectRoot, 'src', 'app', 'api', 'health', 'route.ts'),
      "export const runtime = 'nodejs'; export const maxDuration = 300; export function GET() {}\n");
    fs.writeFileSync(path.join(projectRoot, 'package.json'), '{}');
    fs.writeFileSync(path.join(projectRoot, 'pnpm-lock.yaml'), '');
    fs.writeFileSync(path.join(projectRoot, 'next.config.mjs'), 'export default {}');
    fs.writeFileSync(path.join(projectRoot, 'vercel.json'), JSON.stringify({ routes: [] }));
    const manifests = writeRouteManifests(buildRoot);
    const future = new Date(Date.now() + 2_000);
    for (const pathname of manifests) fs.utimesSync(pathname, future, future);

    expect(() => assertFreshNextBuild(projectRoot, manifests)).not.toThrow();
    const baseline = extractRoutesBaseline(projectRoot, '.next') as {
      routeHandlers: Array<{
        routePath: string;
        methods: string[];
        config: Record<string, unknown>;
      }>;
      staticParams: Array<{ count: number; pathsSha256: string }>;
      projectRewrites: { beforeFiles: unknown[] };
    };
    expect(baseline.routeHandlers).toEqual(expect.arrayContaining([
      expect.objectContaining({
        routePath: '/api/health',
        methods: ['GET'],
        config: { maxDuration: 300, runtime: 'nodejs' },
      }),
    ]));
    expect(baseline.staticParams[0]).toEqual(expect.objectContaining({ count: 2 }));
    expect(baseline.projectRewrites.beforeFiles).toHaveLength(1);

    const later = new Date(future.getTime() + 2_000);
    fs.utimesSync(path.join(projectRoot, 'src', 'app', 'api', 'health', 'route.ts'), later, later);
    expect(() => assertFreshNextBuild(projectRoot, manifests)).toThrow(/older than production inputs/);
  });

  it('extracts widget tags, attributes, globals, parts, events, and both protocol versions from source', () => {
    const outputRoot = temporaryRoot('architecture-widget-');
    const channelRoot = path.join(outputRoot, 'public', 'scripts', 'prod', 'latest');
    fs.mkdirSync(channelRoot, { recursive: true });
    const build = fakeWidgetBuild(outputRoot, channelRoot);
    writeFakeWidgetArtifacts(build);
    const baseline = extractWidgetContractBaseline(process.cwd(), build) as {
      bundles: {
        manifest: Record<string, unknown>;
        termIndexes: Array<{ file: string; recordCount: number; sha256: string }>;
        bundleVerification: {
          artifacts: Array<{ id: string; files: string[]; verifiedStrings: string[] }>;
        };
      };
      customElements: Array<{ tagName: string; observedAttributes: string[]; events: string[]; parts: string[] }>;
      globalApi: { methods: string[]; typeSchemas: Record<string, unknown> };
      protocols: Array<Record<string, unknown>>;
    };
    expect(baseline.customElements.map((element) => element.tagName)).toEqual([
      'dao-modal-frame', 'dao-term', 'dao-term-popover', 'dao-term-widget', 'daoyuan-applause',
    ]);
    expect(baseline.customElements.find((element) => element.tagName === 'daoyuan-applause'))
      .toEqual(expect.objectContaining({
        observedAttributes: ['aria-label', 'character-id', 'disabled', 'version'],
        parts: ['surface', 'visual'],
        events: [
          'daoyuan-applause-action',
          'daoyuan-applause-error',
          'daoyuan-applause-ready',
          'daoyuan-applause-state-change',
          'daoyuan-applause-surface-change',
        ],
      }));
    expect(baseline.globalApi.methods).toEqual(['autoInstall', 'install', 'uninstall']);
    expect(stableJson(baseline.globalApi.typeSchemas)).toContain('"scanRules"');
    expect(stableJson(baseline.globalApi.typeSchemas)).toContain('"v52"');
    expect(baseline.protocols).toEqual([
      expect.objectContaining({
        id: 'modal-embed',
        source: 'daoyuan-embed',
        version: 2,
        iframeToParentTypes: ['close', 'error', 'ready', 'route-change', 'share'],
        parentToIframeTypes: ['close-request', 'focus-request'],
      }),
      expect.objectContaining({
        id: 'applause-embed',
        hostSource: 'daoyuan-applause-host',
        embedSource: 'daoyuan-applause-embed',
        version: 3,
        hostTypes: ['anchor', 'dismiss', 'gesture', 'release'],
        embedTypes: ['action', 'error', 'ready', 'state', 'surface'],
      }),
    ]);
    expect(stableJson(baseline.protocols)).toContain('"name": "channelId"');
    expect(stableJson(baseline.protocols)).toContain('"name": "ownerId"');
    expect(stableJson(baseline.protocols)).toContain('"name": "count"');
    expect(baseline.bundles.manifest).toEqual(expect.objectContaining({
      schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
      channel: 'prod',
      sourceVersion: 'v52',
      cache: expect.objectContaining({
        latest: LATEST_CACHE_CONTROL,
      }),
    }));
    const termIndexes = Object.fromEntries(
      baseline.bundles.termIndexes.map((contract) => [contract.file, contract]),
    );
    expect(termIndexes['term-index/latest.json']).toEqual(expect.objectContaining({ recordCount: 1 }));
    expect(termIndexes['term-index/latest.json']?.sha256).toBe(termIndexes['term-index/v52.json']?.sha256);
    expect(baseline.bundles.bundleVerification.artifacts).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'loader',
        files: ['daoyuan-term-widget.js', 'daoyuan-term-widget.min.js'],
        verifiedStrings: expect.arrayContaining(['DaoYuanTermWidget', 'autoInstall']),
      }),
      expect.objectContaining({
        id: 'runtime',
        files: ['daoyuan-term-widget.runtime.js', 'daoyuan-term-widget.runtime.min.js'],
        verifiedStrings: expect.arrayContaining(['dao-term-popover', 'route-change']),
      }),
      expect.objectContaining({
        id: 'applause',
        files: ['daoyuan-applause.js', 'daoyuan-applause.min.js'],
        verifiedStrings: expect.arrayContaining(['data-app-origin', 'daoyuan-applause-host']),
      }),
    ]));

    fs.writeFileSync(path.join(channelRoot, build.manifest.files.applauseMin!), 'export{};\n');
    expect(() => extractWidgetContractBaseline(process.cwd(), build))
      .toThrow(/daoyuan-applause\.min\.js is missing applause contract strings/u);
  });

  it('combines fixed Scripts public assets with temporary Widget build outputs', () => {
    const projectRoot = process.cwd();
    const generatedRoot = temporaryRoot('architecture-public-data-');
    const widgetRoot = temporaryRoot('architecture-public-widget-');
    const generatedPublic = path.join(generatedRoot, 'public');
    const channelRoot = path.join(widgetRoot, 'public', 'scripts', 'prod', 'latest');
    fs.mkdirSync(generatedPublic, { recursive: true });
    fs.mkdirSync(channelRoot, { recursive: true });
    fs.writeFileSync(path.join(generatedPublic, 'applause-character-registry.json'), '{}');
    fs.writeFileSync(path.join(channelRoot, 'baseline-only.js'), 'export {};');
    const baseline = extractPublicAssetsBaseline(
      projectRoot,
      generatedRoot,
      fakeWidgetBuild(widgetRoot, channelRoot),
    ) as { assets: Array<{ urlPath: string; sources: string[] }> };
    const paths = baseline.assets.map((asset) => asset.urlPath);
    expect(paths).toContain('/scripts/fixture.html');
    expect(paths).toContain('/scripts/prod/latest/baseline-only.js');
    expect(baseline.assets.find(({ urlPath }) => urlPath === '/scripts/fixture.html'))
      .toEqual(expect.objectContaining({ sources: ['scripts-public'] }));
    expect(baseline.assets.find(({ urlPath }) => urlPath === '/scripts/prod/latest/baseline-only.js'))
      .toEqual(expect.objectContaining({ sources: ['temporary-widget-build'] }));
    expect(paths).not.toContain('/scripts/prod/latest/daoyuan-applause.js');
  });
});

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

function writeRouteManifests(buildRoot: string): string[] {
  const files: Record<string, unknown> = {
    'BUILD_ID': 'fixture',
    'app-path-routes-manifest.json': {
      '/api/health/route': '/api/health',
    },
    'routes-manifest.json': {
      version: 3,
      headers: [{ source: '/asset.json', headers: [{ key: 'Cache-Control', value: 'public' }], regex: 'secret-internal' }],
      rewrites: {
        beforeFiles: [
          { source: '/old', destination: '/new', regex: 'internal' },
          { source: '/:nxtIversion', destination: '/(.):nxtIversion', regex: 'internal' },
        ],
        afterFiles: [],
        fallback: [],
      },
    },
    'prerender-manifest.json': {
      version: 4,
      routes: {
        '/v52/a': { srcRoute: '/[version]/[name]', initialRevalidateSeconds: false },
        '/v52/b': { srcRoute: '/[version]/[name]', initialRevalidateSeconds: false, initialStatus: 201 },
      },
      dynamicRoutes: { '/[version]/[name]': { fallback: null, routeRegex: 'internal' } },
      notFoundRoutes: [],
      preview: { previewModeId: 'must-not-leak' },
    },
  };
  return Object.entries(files).map(([filename, value]) => {
    const pathname = path.join(buildRoot, filename);
    fs.writeFileSync(pathname, filename.endsWith('.json') ? JSON.stringify(value) : String(value));
    return pathname;
  });
}

function fakeWidgetBuild(outputRoot: string, channelRoot: string): WidgetArtifactBuild {
  const manifest: ScriptReleaseManifest = {
    channel: 'prod',
    releaseId: 'fixture',
    gitSha: 'fixture',
    sourceVersion: 'v52',
    generatedAt: '2000-01-01T00:00:00.000Z',
    assetOrigin: 'https://assets.invalid',
    appOrigin: 'https://app.invalid',
    cache: {
      latest: LATEST_CACHE_CONTROL,
      release: 'public, max-age=31536000, immutable',
    },
    files: {
      loader: 'daoyuan-term-widget.js',
      loaderMin: 'daoyuan-term-widget.min.js',
      runtime: 'daoyuan-term-widget.runtime.js',
      runtimeMin: 'daoyuan-term-widget.runtime.min.js',
      applause: 'daoyuan-applause.js',
      applauseMin: 'daoyuan-applause.min.js',
      termIndexLatest: 'term-index/latest.json',
      termIndexes: ['term-index/v52.json'],
    },
  };
  return { outputRoot, channelRoot, manifest };
}

function writeFakeWidgetArtifacts(build: WidgetArtifactBuild): void {
  const contractStrings = [
    'dao-modal-frame',
    'dao-term',
    'dao-term-popover',
    'dao-term-widget',
    'daoyuan-applause',
    'dao-term-popover-change',
    'dao-term-popover-close',
    'dao-term-popover-open',
    'daoyuan-applause-action',
    'daoyuan-applause-error',
    'daoyuan-applause-ready',
    'daoyuan-applause-state-change',
    'daoyuan-applause-surface-change',
    'data-app-origin',
    'data-local-mode',
    'data-daoyuan-applause',
    'data-daoyuan-applause-surface',
    'aria-label',
    'character-id',
    'disabled',
    'lang',
    'src',
    'version',
    'visual',
    'DaoYuanTermWidget',
    'autoInstall',
    'install',
    'uninstall',
    'daoyuan-term-widget.runtime.js',
    'daoyuan-term-widget.runtime.min.js',
    'daoyuan-embed',
    'daoyuan-applause-host',
    'daoyuan-applause-embed',
    'ready',
    'close',
    'route-change',
    'share',
    'error',
    'close-request',
    'focus-request',
    'anchor',
    'dismiss',
    'gesture',
    'release',
    'action',
    'state',
    'surface',
  ];
  const source = `export const contract = ${JSON.stringify(contractStrings)};\n`;
  const files = build.manifest.files;
  for (const filename of [files.loader, files.runtime, files.applause]) {
    if (filename) fs.writeFileSync(path.join(build.channelRoot, filename), source);
  }
  for (const filename of [files.loaderMin, files.runtimeMin, files.applauseMin]) {
    if (filename) fs.writeFileSync(path.join(build.channelRoot, filename), source);
  }

  const termIndexRoot = path.join(build.channelRoot, 'term-index');
  fs.mkdirSync(termIndexRoot, { recursive: true });
  const termIndexData = {
    sourceVersion: 'v52',
    generatedAt: '2000-01-01T00:00:00.000Z',
    canonicalOrigin: 'https://canonical.invalid',
    assetOrigin: 'https://assets.invalid',
    appOrigin: 'https://app.invalid',
    records: [{
      id: 'character:fixture',
      kind: 'character',
      title: 'Fixture',
      terms: ['Fixture'],
      summary: 'Fixture summary',
      href: 'https://app.invalid/v52/characters/fixture',
      embedHref: 'https://app.invalid/embed/v52/characters/fixture',
    }],
  };
  const termIndex = { schemaVersion: 3, data: termIndexData };
  fs.writeFileSync(path.join(build.channelRoot, files.termIndexLatest), JSON.stringify(termIndex));
  fs.writeFileSync(path.join(build.channelRoot, files.termIndexes[0]!), JSON.stringify({
    ...termIndex,
    data: { ...termIndex.data, generatedAt: '2099-01-01T00:00:00.000Z' },
  }));
  fs.writeFileSync(
    path.join(build.channelRoot, 'manifest.json'),
    JSON.stringify(encodeScriptReleaseManifest(build.manifest)),
  );
}
