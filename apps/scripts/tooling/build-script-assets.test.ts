import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { runInNewContext } from 'node:vm';
import os from 'node:os';
import path from 'node:path';
import {
  TERM_INDEX_SCHEMA_VERSION,
  decodeTermIndexJson,
} from '@daoyuan/catalog/terms/index';
import {
  PUBLISHED_VERSION_KEYS,
  TERM_INDEX_LATEST_VERSION_KEY,
} from '@daoyuan/catalog/versioning';
import { buildScriptAssets, getScriptOutputPaths, type BuildScriptAssetsOptions } from './build-script-assets';
import {
  SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
  decodeScriptReleaseManifestJson,
} from './script-release-manifest';
import {
  type TermSummaryFile,
  generateTermSummaries,
  readTermSummaryFile,
  termSummaryOutputPath,
  writeTermSummaryFile,
} from '@daoyuan/catalog-data/term-summaries';
import { catalogDataPackageRoot } from '@daoyuan/catalog-data/paths';
import { PREVIEW_DIAGNOSTICS_MARKER } from './script-loader-variant';

const productionPublicKeyRegistry = {
  schemaVersion: 1,
  data: {
    trustDomain: 'production',
    keys: {
      'production-2026-01': {
        algorithm: 'Ed25519',
        format: 'raw',
        encoding: 'base64url',
        value: 'A'.repeat(43),
      },
    },
  },
};

type BundleOptions = Parameters<NonNullable<BuildScriptAssetsOptions['bundleBuilder']>>[0];

function writeTestBundle(options: BundleOptions, contents: string): void {
  const outfile = options.outfile;
  fs.mkdirSync(path.dirname(outfile), { recursive: true });
  fs.writeFileSync(outfile, contents);
}

function makeStrictSummaryRoot(): string {
  const summaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-summary-strict-'));
  for (const version of PUBLISHED_VERSION_KEYS) {
    const source = readTermSummaryFile(
      path.join(catalogDataPackageRoot, 'data', 'catalog', 'versions', version, 'term-summaries.json'),
    );
    const strictFile: TermSummaryFile = {
      ...source,
      records: Object.fromEntries(Object.entries(source.records).map(([id, record]) => [
        id,
        {
          ...record,
          summary: record.kind === 'character' ? '道渊公开角色词条' : '道渊公开设定词条',
          model: null,
          generatedBy: 'manual',
          qualityIssues: [],
        },
      ])),
    };
    const outputPath = termSummaryOutputPath(summaryRoot, version);
    writeTermSummaryFile(outputPath, strictFile);
  }
  return summaryRoot;
}

describe('buildScriptAssets', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('writes the channel latest package with schema v3 term index envelopes and release manifest', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
    const summaryRoot = makeStrictSummaryRoot();

    try {
      await buildScriptAssets({
        outputRoot,
        summaryRoot,
        channel: 'preview',
        releaseId: '20260707153022-a1b2c3d',
        gitSha: 'a1b2c3d4',
        canonicalOrigin: 'https://daoyuan.mayuworld.com',
        assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
        appOrigin: 'https://daoyuan-preview.example.com',
        bundleWidget: false,
      });

      const paths = getScriptOutputPaths(outputRoot, 'preview');
      for (const version of PUBLISHED_VERSION_KEYS) {
        expect(fs.existsSync(path.join(paths.termIndexDir, `${version}.json`))).toBe(true);
      }

      const latestSource = fs.readFileSync(path.join(paths.termIndexDir, 'latest.json'), 'utf8');
      const persistedLatest: unknown = JSON.parse(latestSource);
      const latestEnvelope = decodeTermIndexJson(latestSource);
      const latest = latestEnvelope.data;
      expect(persistedLatest).toMatchObject({
        schemaVersion: TERM_INDEX_SCHEMA_VERSION,
        data: { sourceVersion: TERM_INDEX_LATEST_VERSION_KEY },
      });
      expect(latestEnvelope.schemaVersion).toBe(TERM_INDEX_SCHEMA_VERSION);
      expect(latest.sourceVersion).toBe(TERM_INDEX_LATEST_VERSION_KEY);
      expect(latest.assetOrigin).toBe('https://cdn.daoyuan.mayuworld.com');
      expect(latest.appOrigin).toBe('https://daoyuan-preview.example.com');
      expect(latest.records?.length).toBeGreaterThan(0);
      expect(latest.records?.find((record) => record.kind === 'character')?.summary)
        .toBe('道渊公开角色词条');
      expect(latest.records?.find((record) => record.kind === 'lore')?.summary)
        .toBe('道渊公开设定词条');

      const manifestSource = fs.readFileSync(paths.manifest, 'utf8');
      const persistedManifest: unknown = JSON.parse(manifestSource);
      const manifest = decodeScriptReleaseManifestJson(manifestSource).data;
      expect(persistedManifest).toMatchObject({
        schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
        data: {
          channel: 'preview',
          releaseId: '20260707153022-a1b2c3d',
          gitSha: 'a1b2c3d4',
        },
      });
      expect(manifest).toMatchObject({
        channel: 'preview',
        releaseId: '20260707153022-a1b2c3d',
        gitSha: 'a1b2c3d4',
      });
      expect(manifest.files).toMatchObject({
        loader: 'daoyuan-term-widget.js',
        loaderMin: 'daoyuan-term-widget.min.js',
        runtime: 'daoyuan-term-widget.runtime.js',
        runtimeMin: 'daoyuan-term-widget.runtime.min.js',
        applause: 'daoyuan-applause.js',
        applauseMin: 'daoyuan-applause.min.js',
        workshop: 'daoyuan-workshop.js',
        workshopMin: 'daoyuan-workshop.min.js',
        workshopController: 'daoyuan-workshop-controller.js',
        workshopControllerMin: 'daoyuan-workshop-controller.min.js',
        workshopSentry: 'daoyuan-workshop-sentry.js',
        termIndexLatest: 'term-index/latest.json',
      });
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
      fs.rmSync(summaryRoot, { recursive: true, force: true });
    }
  });

  it('writes readable and minified loader/runtime bundles as matched pairs', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
    const summaryRoot = makeStrictSummaryRoot();
    const build = vi.fn(async (options: BundleOptions) => {
      let contents: string;
      if (options.outfile?.endsWith('daoyuan-term-widget.runtime.min.js')) {
        contents = 'min runtime bundle with autoInstall';
      } else if (options.outfile?.endsWith('daoyuan-term-widget.runtime.js')) {
        contents = 'runtime bundle with autoInstall';
      } else if (options.outfile?.endsWith('daoyuan-term-widget.min.js')) {
        contents = 'min loader bundle with daoyuan-term-widget.runtime.min.js';
      } else if (options.outfile?.endsWith('daoyuan-applause.min.js')) {
        contents = 'min applause bundle with daoyuan-applause';
      } else if (options.outfile?.endsWith('daoyuan-applause.js')) {
        contents = 'applause bundle with daoyuan-applause';
      } else {
        contents = 'loader bundle with daoyuan-term-widget.runtime.js';
      }
      writeTestBundle(options, contents);
    });
    try {
      await buildScriptAssets({
        outputRoot,
        summaryRoot,
        canonicalOrigin: 'https://daoyuan.mayuworld.com',
        assetOrigin: 'http://127.0.0.1:3000',
        appOrigin: 'http://127.0.0.1:3000',
        sentryDsn: 'https://browser@example.ingest.sentry.io/2',
        bundleBuilder: build,
      });

      const paths = getScriptOutputPaths(outputRoot, 'prod');
      expect(fs.existsSync(paths.loaderBundle)).toBe(true);
      expect(fs.existsSync(paths.loaderMinBundle)).toBe(true);
      expect(fs.existsSync(paths.runtimeBundle)).toBe(true);
      expect(fs.existsSync(paths.runtimeMinBundle)).toBe(true);
      expect(fs.existsSync(paths.applauseBundle)).toBe(true);
      expect(fs.existsSync(paths.applauseMinBundle)).toBe(true);
      expect(fs.existsSync(paths.workshopBundle)).toBe(true);
      expect(fs.existsSync(paths.workshopMinBundle)).toBe(true);
      expect(fs.existsSync(paths.workshopControllerBundle)).toBe(true);
      expect(fs.existsSync(paths.workshopControllerMinBundle)).toBe(true);
      expect(fs.existsSync(paths.workshopSentryBundle)).toBe(true);
      expect(fs.readFileSync(paths.loaderBundle, 'utf8')).toContain('daoyuan-term-widget.runtime.js');
      expect(fs.readFileSync(paths.loaderMinBundle, 'utf8')).toContain('daoyuan-term-widget.runtime.min.js');
      expect(fs.readFileSync(paths.runtimeBundle, 'utf8')).toContain('autoInstall');
      expect(fs.readFileSync(paths.runtimeMinBundle, 'utf8')).toContain('autoInstall');
      expect(fs.readFileSync(paths.applauseBundle, 'utf8')).toContain('daoyuan-applause');
      expect(fs.readFileSync(paths.applauseMinBundle, 'utf8')).toContain('daoyuan-applause');
      expect(build).toHaveBeenCalledTimes(11);
      expect(build).toHaveBeenCalledWith(expect.objectContaining({
        outfile: paths.loaderBundle,
        minify: false,
      }));
      expect(build).toHaveBeenCalledWith(expect.objectContaining({
        outfile: paths.loaderMinBundle,
        minify: true,
      }));
      expect(build).toHaveBeenCalledWith(expect.objectContaining({
        outfile: paths.workshopControllerMinBundle,
        external: ['./daoyuan-workshop-sentry.js'],
        minify: true,
        define: expect.objectContaining({
          __DAOYUAN_WORKSHOP_APP_ORIGIN__: '"http://127.0.0.1:3000"',
          __DAOYUAN_WORKSHOP_CHANNEL__: '"prod"',
          __DAOYUAN_WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY__: 'null',
          __DAOYUAN_WORKSHOP_RELEASE_ID__: '"local"',
          __DAOYUAN_WORKSHOP_SENTRY_DSN__: '"https://browser@example.ingest.sentry.io/2"',
        }),
      }));
      expect(build).toHaveBeenCalledWith(expect.objectContaining({
        outfile: paths.workshopBundle,
        external: ['./daoyuan-workshop-sentry.js'],
        define: expect.not.objectContaining({
          __DAOYUAN_WORKSHOP_SENTRY_DSN__: expect.anything(),
        }),
      }));
      expect(build).toHaveBeenCalledWith(expect.objectContaining({
        outfile: paths.workshopMinBundle,
        external: ['./daoyuan-workshop-sentry.js'],
      }));
      expect(build).toHaveBeenCalledWith(expect.objectContaining({
        outfile: paths.workshopSentryBundle,
        minify: true,
      }));
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
      fs.rmSync(summaryRoot, { recursive: true, force: true });
    }
  });

  it('identifies mutable local Workshop builds by stable emitted code, not the local label', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-workshop-build-id-'));
    const summaryRoot = makeStrictSummaryRoot();
    let controllerRevision = 1;
    let reporterRevision = 1;
    const build: NonNullable<Parameters<typeof buildScriptAssets>[0]>['bundleBuilder'] = async (options) => {
      const entry = options.entryPoints[0]!;
      let content = '// fixture';
      if (entry.includes('workshop-')) {
        content = `globalThis.buildIdentity = ${options.define?.__DAOYUAN_WORKSHOP_BUILD_ID__ ?? 'undefined'};`;
        if (entry.includes('controller')) content += `\n// controller revision ${controllerRevision}`;
        if (entry.includes('sentry')) content += `\n// reporter revision ${reporterRevision}`;
      } else if (entry.endsWith('/loader.ts')) {
        content = `// daoyuan-term-widget.runtime${options.minify ? '.min' : ''}.js`;
      }
      writeTestBundle(options, content);
    };
    const readIdentities = () => {
      const paths = getScriptOutputPaths(outputRoot, 'prod');
      return [paths.workshopBundle, paths.workshopMinBundle, paths.workshopControllerBundle, paths.workshopControllerMinBundle]
        .map((file) => {
          const context: { buildIdentity?: unknown } = {};
          runInNewContext(fs.readFileSync(file, 'utf8'), context);
          return context.buildIdentity;
        });
    };
    try {
      const options = { outputRoot, summaryRoot, bundleBuilder: build };
      await buildScriptAssets(options);
      const first = readIdentities();
      expect(first[0]).toEqual(expect.stringMatching(/^[a-f0-9]{64}$/u));
      expect(new Set(first).size).toBe(1);
      await buildScriptAssets(options);
      expect(readIdentities()).toEqual(first);
      controllerRevision = 2;
      await buildScriptAssets(options);
      const updated = readIdentities();
      expect(new Set(updated).size).toBe(1);
      expect(updated[0]).not.toBe(first[0]);
      reporterRevision = 2;
      await buildScriptAssets(options);
      expect(readIdentities()[0]).not.toBe(updated[0]);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
      fs.rmSync(summaryRoot, { recursive: true, force: true });
    }
  });

  it('distinguishes registry schema, trust-domain, and release requirements', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));

    try {
      await expect(buildScriptAssets({
        outputRoot,
        channel: 'preview',
        dymodPublicKeyRegistry: {},
      })).rejects.toThrow(
        'Workshop controller public key registry does not match its schema',
      );
      await expect(buildScriptAssets({
        outputRoot,
        channel: 'preview',
        dymodPublicKeyRegistry: productionPublicKeyRegistry,
      })).rejects.toThrow(
        'Workshop controller preview channel requires the preview trust domain',
      );
      await expect(buildScriptAssets({
        outputRoot,
        channel: 'prod',
        releaseId: '20260727000000-a1b2c3d',
        dymodPublicKeyRegistry: null,
      })).rejects.toThrow(
        'Workshop controller public key registry cannot be disabled for release builds',
      );
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('builds diagnostics only into readable and minified preview loaders', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
    const summaryRoot = makeStrictSummaryRoot();
    const build = vi.fn(async (options: BundleOptions) => {
      const entryPoint = options.entryPoints[0] ?? '';
      const isPreviewLoader = entryPoint.endsWith('/preview-loader.ts');
      const contents = isPreviewLoader
        ? `preview loader ${PREVIEW_DIAGNOSTICS_MARKER}`
        : 'runtime or applause bundle';
      writeTestBundle(options, contents);
    });

    try {
      await buildScriptAssets({
        outputRoot,
        summaryRoot,
        channel: 'preview',
        canonicalOrigin: 'https://preview.daoyuan.mayuworld.com',
        assetOrigin: 'https://preview.scripts.daoyuan.mayuworld.com',
        appOrigin: 'https://preview.daoyuan.mayuworld.com',
        bundleBuilder: build,
      });

      const paths = getScriptOutputPaths(outputRoot, 'preview');
      expect(fs.readFileSync(paths.loaderBundle, 'utf8')).toContain(PREVIEW_DIAGNOSTICS_MARKER);
      expect(fs.readFileSync(paths.loaderMinBundle, 'utf8')).toContain(PREVIEW_DIAGNOSTICS_MARKER);
      const loaderCalls = build.mock.calls
        .map(([options]) => options)
        .filter((options) => options.outfile === paths.loaderBundle || options.outfile === paths.loaderMinBundle);
      expect(loaderCalls).toHaveLength(2);
      expect(loaderCalls.every((options) => options.entryPoints[0]?.endsWith('/preview-loader.ts'))).toBe(true);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
      fs.rmSync(summaryRoot, { recursive: true, force: true });
    }
  });

  it('uses production Wiki and Scripts zone origins for Vercel production builds', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
    const summaryRoot = makeStrictSummaryRoot();
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_CANONICAL_ORIGIN', '');
    vi.stubEnv('NEXT_PUBLIC_SCRIPT_ASSET_ORIGIN', '');
    vi.stubEnv('NEXT_PUBLIC_SCRIPT_APP_ORIGIN', '');

    try {
      await buildScriptAssets({
        outputRoot,
        summaryRoot,
        bundleWidget: false,
      });

      const paths = getScriptOutputPaths(outputRoot, 'prod');
      const latest = decodeTermIndexJson(
        fs.readFileSync(path.join(paths.termIndexDir, 'latest.json'), 'utf8'),
      ).data;
      expect(latest.assetOrigin).toBe('https://scripts.daoyuan.mayuworld.com');
      expect(latest.appOrigin).toBe('https://daoyuan.mayuworld.com');
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
      fs.rmSync(summaryRoot, { recursive: true, force: true });
    }
  });

  it('uses the local Wiki and Scripts zone origins for development builds', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
    const summaryRoot = makeStrictSummaryRoot();
    vi.stubEnv('VERCEL_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_CANONICAL_ORIGIN', '');
    vi.stubEnv('NEXT_PUBLIC_SCRIPT_ASSET_ORIGIN', '');
    vi.stubEnv('NEXT_PUBLIC_SCRIPT_APP_ORIGIN', '');
    vi.stubEnv('VERCEL_BRANCH_URL', '');
    vi.stubEnv('VERCEL_URL', 'deployment.example.vercel.app');

    try {
      await buildScriptAssets({
        outputRoot,
        summaryRoot,
        bundleWidget: false,
      });

      const paths = getScriptOutputPaths(outputRoot, 'prod');
      const latest = decodeTermIndexJson(
        fs.readFileSync(path.join(paths.termIndexDir, 'latest.json'), 'utf8'),
      ).data;
      expect(latest.assetOrigin).toBe('http://127.0.0.1:3002');
      expect(latest.appOrigin).toBe('http://127.0.0.1:3000');
      expect(latest.records?.[0]?.href).toMatch(/^http:\/\/127\.0\.0\.1:3000\//u);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
      fs.rmSync(summaryRoot, { recursive: true, force: true });
    }
  });

  it('uses Preview Wiki and Scripts origins without Production fallback', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
    const summaryRoot = makeStrictSummaryRoot();
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_CANONICAL_ORIGIN', '');
    vi.stubEnv('NEXT_PUBLIC_SCRIPT_ASSET_ORIGIN', '');
    vi.stubEnv('NEXT_PUBLIC_SCRIPT_APP_ORIGIN', '');

    try {
      await buildScriptAssets({
        outputRoot,
        summaryRoot,
        bundleWidget: false,
      });

      const paths = getScriptOutputPaths(outputRoot, 'prod');
      const latest = decodeTermIndexJson(
        fs.readFileSync(path.join(paths.termIndexDir, 'latest.json'), 'utf8'),
      ).data;
      expect(latest.assetOrigin).toBe('https://preview.scripts.daoyuan.mayuworld.com');
      expect(latest.appOrigin).toBe('https://preview.daoyuan.mayuworld.com');
      expect(latest.records?.[0]?.href).toMatch(/^https:\/\/preview\.daoyuan\.mayuworld\.com\//u);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
      fs.rmSync(summaryRoot, { recursive: true, force: true });
    }
  });

  it('rejects no-llm baseline summaries by default', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
    const summaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-summary-baseline-'));

    try {
      await generateTermSummaries({
        noLlm: true,
        outputRoot: summaryRoot,
      });

      await expect(buildScriptAssets({
        outputRoot,
        summaryRoot,
        bundleWidget: false,
      })).rejects.toThrow('baseline term summary');
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
      fs.rmSync(summaryRoot, { recursive: true, force: true });
    }
  });

  it('rejects stale term summaries before writing term-index assets', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
    const summaryRoot = makeStrictSummaryRoot();
    const summaryPath = termSummaryOutputPath(
      summaryRoot,
      TERM_INDEX_LATEST_VERSION_KEY,
    );
    const summaryFile = readTermSummaryFile(summaryPath);
    const firstRecordId = Object.keys(summaryFile.records)[0];
    summaryFile.records[firstRecordId].sourceHash = `sha256:${'0'.repeat(64)}`;
    writeTermSummaryFile(summaryPath, summaryFile);

    try {
      await expect(buildScriptAssets({
        outputRoot,
        summaryRoot,
        bundleWidget: false,
      })).rejects.toThrow('stale term summary');
      expect(fs.existsSync(path.join(outputRoot, 'public', 'scripts', 'prod', 'latest', 'term-index'))).toBe(false);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
      fs.rmSync(summaryRoot, { recursive: true, force: true });
    }
  });
});
