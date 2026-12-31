// @vitest-environment node

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { runInNewContext } from 'node:vm';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Metafile, type Plugin } from 'esbuild';
import {
  TERM_INDEX_SCHEMA_VERSION,
  termIndexCodec,
} from '@daoyuan/content/terms/index';
import {
  PUBLISHED_VERSION_KEYS,
  TERM_INDEX_LATEST_VERSION_KEY,
} from '@daoyuan/content/versioning';
import { buildScriptAssets, getScriptOutputPaths, type BuildScriptAssetsOptions } from './build-script-assets';
import {
  SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
  decodeScriptReleaseManifestJson,
} from '../release/script-release-manifest';
import {
  type TermSummaryFile,
  readTermSummaryFile,
  writeTermSummaryFile,
} from '@daoyuan/data/term-summaries';
import { catalogSeriesPath } from '@daoyuan/data/paths';
import { PREVIEW_DIAGNOSTICS_MARKER } from '@daoyuan/terms-widget/loader/preview-diagnostics/marker';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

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

const controllerInstallPort: Plugin = {
  name: 'controller-install-port',
  setup(builder) {
    builder.onResolve({ filter: /^@daoyuan\/tavern-runtime\/runtime$/ }, ({ path: modulePath }) => (
      { path: modulePath, namespace: 'controller-install-port' }
    ));
    builder.onLoad({ filter: /.*/, namespace: 'controller-install-port' }, () => ({
      contents: `
        export const installWorkshopTavernHost = (registration, _window, _registry, dsn) => ({ registration, dsn });
        export function createWorkshopTavernOwnerBridge() {}
      `,
    }));
  },
};

function observeControllerInstallation(source: string) {
  const controllerModule = { exports: {} as {
    installWorkshopTavernController: () => { registration: { buildId?: string }; dsn: string | null };
  } };
  runInNewContext(source, { module: controllerModule, window: {} });
  return controllerModule.exports.installWorkshopTavernController();
}

function makeStrictSummaryRoot(): string {
  const summaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-summary-strict-'));
  for (const version of PUBLISHED_VERSION_KEYS) {
    const source = readTermSummaryFile(
      catalogSeriesPath(version, 'term-summaries.json'),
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
    const outputPath = catalogSeriesPath(version, 'term-summaries.json', summaryRoot);
    writeTermSummaryFile(outputPath, strictFile);
  }
  return summaryRoot;
}

describe('buildScriptAssets', () => {
  // Strict summaries are read-only build inputs, so the cases share one copy.
  let summaryRoot: string;
  beforeAll(() => {
    summaryRoot = makeStrictSummaryRoot();
  });
  afterAll(() => {
    fs.rmSync(summaryRoot, { recursive: true, force: true });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps source maps private and ships exactly the JavaScript associated with their Debug IDs', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-maps-'));
    try {
      const manifest = await buildScriptAssets({
        outputRoot, summaryRoot, channel: 'prod',
        releaseId: '20261019000000-a1b2c3d', gitSha: 'a1b2c3d',
        dymodPublicKeyRegistry: productionPublicKeyRegistry,
        sourceMaps: true,
      });
      const paths = getScriptOutputPaths(outputRoot, 'prod');
      expect(fs.readdirSync(paths.channelRoot).some(file => file.endsWith('.map'))).toBe(false);
      for (const file of Object.values(manifest.files).flat().filter(file => file.endsWith('.js'))) {
        const shipped = fs.readFileSync(path.join(paths.channelRoot, file), 'utf8');
        const staged = fs.readFileSync(path.join(paths.sourceMapRoot, file), 'utf8');
        const map = JSON.parse(fs.readFileSync(path.join(paths.sourceMapRoot, `${file}.map`), 'utf8'));
        expect(shipped).toBe(staged);
        expect(map.debugId).toMatch(/^[a-f0-9-]{36}$/u);
        expect(shipped).toContain(map.debugId);
        expect(map.sourcesContent.some((source: string) => source.length > 0)).toBe(true);
      }
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('writes the channel latest package with schema v3 term index envelopes and release manifest', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));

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
      const latestEnvelope = termIndexCodec.decodeJson(latestSource);
      const latest = latestEnvelope.data;
      expect(persistedLatest).toMatchObject({
        schemaVersion: TERM_INDEX_SCHEMA_VERSION,
        data: { sourceVersion: TERM_INDEX_LATEST_VERSION_KEY },
      });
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
    }
  });

  it.each(['prod', 'preview'] as const)('builds a complete %s package with a deferred Sentry SDK', async (channel) => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
    const outputs = new Map<string, Metafile['outputs'][string]>();
    // Absolute paths of each output's source inputs, and the imports of each source.
    const outputSources = new Map<string, string[]>();
    const sourceImports = new Map<string, string[]>();
    // Every module each bundle's build read, including those tree shaking dropped.
    const buildInputs = new Map<string, string[]>();
    const paths = getScriptOutputPaths(outputRoot, channel);
    const sentryDsn = 'https://browser@example.ingest.sentry.io/2';
    try {
      const manifest = await buildScriptAssets({
        outputRoot,
        summaryRoot,
        channel,
        canonicalOrigin: 'https://daoyuan.mayuworld.com',
        assetOrigin: 'http://127.0.0.1:3000',
        appOrigin: 'http://127.0.0.1:3000',
        sentryDsn,
        bundleBuilder: async (options) => {
          const result = await build({ ...options, metafile: true });
          const resolve = (file: string) => path.resolve(options.absWorkingDir, file);
          for (const [file, output] of Object.entries(result.metafile.outputs)) {
            outputs.set(resolve(file), output);
            outputSources.set(resolve(file), Object.keys(output.inputs).map(resolve));
          }
          for (const [file, input] of Object.entries(result.metafile.inputs)) {
            sourceImports.set(resolve(file), input.imports.map(({ path: imported }) => imported));
          }
          buildInputs.set(options.outfile, Object.keys(result.metafile.inputs).map(resolve));
          if (options.outfile === paths.workshopControllerBundle) {
            const controller = await build({
              ...options, format: 'cjs', write: false,
              plugins: [controllerInstallPort],
            });
            expect(observeControllerInstallation(controller.outputFiles[0]!.text).dsn).toBe(sentryDsn);
          }
        },
      });

      const files = Object.values(manifest.files).flat();
      for (const relativePath of files) {
        expect(fs.statSync(path.join(paths.channelRoot, relativePath)).size).toBeGreaterThan(0);
      }
      const diagnosticFiles = files.filter((relativePath) => relativePath.endsWith('.js')
        && fs.readFileSync(path.join(paths.channelRoot, relativePath), 'utf8').includes(PREVIEW_DIAGNOSTICS_MARKER));
      expect(diagnosticFiles.sort()).toEqual(channel === 'preview'
        ? [manifest.files.loader, manifest.files.loaderMin].sort() : []);
      const diagnosticMessages = [...outputSources].filter(([, sources]) => (
        sources.some((source) => source.endsWith('/preview-diagnostics/messages.ts'))
      )).map(([file]) => file);
      expect(diagnosticMessages.sort()).toEqual(channel === 'preview'
        ? [paths.loaderBundle, paths.loaderMinBundle].sort() : []);

      expect(manifest.files.workshopSentry).toBe('daoyuan-workshop-sentry.js');
      for (const file of [paths.workshopBundle, paths.workshopMinBundle,
        paths.workshopControllerBundle, paths.workshopControllerMinBundle]) {
        const output = outputs.get(file);
        expect(Object.keys(output!.inputs).some((input) => input.includes('/@sentry/'))).toBe(false);
        const sdkReferences = output!.imports.filter((dependency) => (
          dependency.path === `./${manifest.files.workshopSentry}`
        ));
        expect(sdkReferences.length).toBeGreaterThan(0);
        expect(sdkReferences.every((dependency) => dependency.kind === 'dynamic-import' && dependency.external)).toBe(true);
      }
      for (const file of [paths.runtimeMinBundle, paths.workshopMinBundle]) {
        expect(outputSources.get(file)!.filter(source => source.includes('/fast-json-patch/')), file).toEqual([]);
      }
      // Zod's named `z` export keeps every locale; English is the only one its errors use.
      for (const [file, sources] of outputSources) {
        expect(sources.filter(source => /\/zod\/v4\/locales\/(?!en\.js$)/u.test(source)), file).toEqual([]);
      }
      // The Applause widget only exchanges messages with its frame, which knows the characters.
      for (const file of [paths.applauseBundle, paths.applauseMinBundle]) {
        expect(outputSources.get(file)!.filter(source => source.includes('character-registry')), file).toEqual([]);
      }
      // Terms Widget reaches Tavern only through the host-operations entry,
      // whose closure holds no installation, controller or schema code.
      const tavernRuntimeRoot = path.join(repoRoot, 'packages/tavern-runtime/');
      const hostOperationsRoot = path.join(tavernRuntimeRoot, 'src/host-operations/');
      for (const file of [paths.loaderBundle, paths.loaderMinBundle, paths.runtimeBundle, paths.runtimeMinBundle]) {
        const tavernRuntimeSources = (outputSources.get(file) ?? [])
          .filter((source) => source.startsWith(tavernRuntimeRoot));
        expect(tavernRuntimeSources, file).not.toHaveLength(0);
        expect(tavernRuntimeSources.filter((source) => !source.startsWith(hostOperationsRoot)), file).toEqual([]);
        for (const source of tavernRuntimeSources) {
          expect(sourceImports.get(source)?.filter((imported) => imported.includes('/zod/')), source).toEqual([]);
        }
      }

      // The bootstrap and the Term Widget loader do not even read an Effect
      // module, so no import can bring Effect into them by escaping tree
      // shaking. The controller, which owns Tavern sessions with Effect, does.
      const readsEffect = (file: string) => (buildInputs.get(file) ?? [])
        .some((input) => input.includes('/node_modules/effect/'));
      for (const file of [paths.workshopBundle, paths.workshopMinBundle, paths.loaderBundle, paths.loaderMinBundle]) {
        expect(buildInputs.has(file), file).toBe(true);
        expect(readsEffect(file), file).toBe(false);
      }
      expect(readsEffect(paths.workshopControllerMinBundle)).toBe(true);
      // The Controller pins the one signed card by hash. Never ship the historical catalog in every script.
      expect(outputSources.get(paths.workshopControllerMinBundle)!.filter(source =>
        source.includes('/manifests/published-manifests/'))).toEqual([]);

      const sdk = outputs.get(paths.workshopSentryBundle);
      expect(Object.keys(sdk!.inputs).some((input) => input.includes('/@sentry/'))).toBe(true);
      expect(sdk!.imports.some((dependency) => dependency.external)).toBe(false);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('keeps local build identity stable and changes it with Controller configuration or SDK bytes', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-workshop-build-id-'));
    const paths = getScriptOutputPaths(outputRoot, 'prod');
    const controllers = [paths.workshopControllerBundle, paths.workshopControllerMinBundle];
    // The bundles hashed into the local build identity.
    const identityInputs = [paths.workshopBundle, paths.workshopMinBundle, ...controllers, paths.workshopSentryBundle];
    let sdkArtifactSuffix = '';
    // A recording bundle boundary: a bundle runs esbuild when its options are new
    // or `genuine` selects it, and otherwise replays the bytes esbuild wrote for
    // the same options. The rebuild that proves stability stays genuine for
    // every identity input; configuration changes rebuild what they reach.
    const recorded = new Map<string, string>();
    let genuine = (_outfile: string) => true;
    let genuineBuilds: string[] = [];
    const options: BuildScriptAssetsOptions = {
      outputRoot, summaryRoot, sentryDsn: 'https://browser@example.ingest.sentry.io/2',
      bundleBuilder: async (bundleOptions) => {
        const key = JSON.stringify(bundleOptions);
        const replay = recorded.get(key);
        if (replay === undefined || genuine(bundleOptions.outfile)) {
          const isController = controllers.includes(bundleOptions.outfile);
          await build({
            ...bundleOptions, format: isController ? 'cjs' : bundleOptions.format,
            plugins: isController ? [controllerInstallPort] : [],
          });
          genuineBuilds.push(bundleOptions.outfile);
          recorded.set(key, fs.readFileSync(bundleOptions.outfile, 'utf8'));
        } else {
          fs.writeFileSync(bundleOptions.outfile, replay);
        }
        if (bundleOptions.outfile === paths.workshopSentryBundle) {
          fs.appendFileSync(bundleOptions.outfile, sdkArtifactSuffix);
        }
      },
    };
    const rebuild = async (selectGenuine: (outfile: string) => boolean) => {
      genuine = selectGenuine;
      genuineBuilds = [];
      await buildScriptAssets(options);
      return controllers.map((file) => (
        observeControllerInstallation(fs.readFileSync(file, 'utf8')).registration.buildId
      ));
    };
    try {
      const first = await rebuild(() => true);
      expect(first[0]).toEqual(expect.any(String));
      expect(new Set(first).size).toBe(1);
      expect(await rebuild((outfile) => identityInputs.includes(outfile))).toEqual(first);
      expect(genuineBuilds.sort()).toEqual([...identityInputs].sort());
      options.sentryDsn = 'https://browser@example.ingest.sentry.io/3';
      const updated = await rebuild(() => false);
      // Only the Controller reads the DSN, so only its bundles are rebuilt.
      expect(genuineBuilds.sort()).toEqual([...controllers].sort());
      expect(new Set(updated).size).toBe(1);
      expect(updated[0]).not.toBe(first[0]);
      sdkArtifactSuffix = '\n// SDK artifact revision\n';
      const sdkUpdated = await rebuild(() => false);
      expect(genuineBuilds).toEqual([]);
      expect(new Set(sdkUpdated).size).toBe(1);
      expect(sdkUpdated[0]).not.toBe(updated[0]);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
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

  it('uses production Wiki and Scripts zone origins for Vercel production builds', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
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
      const latest = termIndexCodec.decodeJson(
        fs.readFileSync(path.join(paths.termIndexDir, 'latest.json'), 'utf8'),
      ).data;
      expect(latest.assetOrigin).toBe('https://scripts.daoyuan.mayuworld.com');
      expect(latest.appOrigin).toBe('https://daoyuan.mayuworld.com');
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('uses the local Wiki and Scripts zone origins for development builds', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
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
      const latest = termIndexCodec.decodeJson(
        fs.readFileSync(path.join(paths.termIndexDir, 'latest.json'), 'utf8'),
      ).data;
      expect(latest.assetOrigin).toBe('http://127.0.0.1:3002');
      expect(latest.appOrigin).toBe('http://127.0.0.1:3000');
      expect(latest.records?.[0]?.href).toMatch(/^http:\/\/127\.0\.0\.1:3000\//u);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('uses Preview Wiki and Scripts origins without Production fallback', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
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
      const latest = termIndexCodec.decodeJson(
        fs.readFileSync(path.join(paths.termIndexDir, 'latest.json'), 'utf8'),
      ).data;
      expect(latest.assetOrigin).toBe('https://preview.scripts.example.com');
      expect(latest.appOrigin).toBe('https://preview.example.com');
      expect(latest.records?.[0]?.href).toMatch(/^https:\/\/preview\.example\.com\//u);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('rejects no-llm baseline summaries by default', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
    const baselineSummaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-summary-baseline-'));
    fs.cpSync(summaryRoot, baselineSummaryRoot, { recursive: true });
    const summaryPath = catalogSeriesPath(TERM_INDEX_LATEST_VERSION_KEY, 'term-summaries.json', baselineSummaryRoot);
    const summaryFile = readTermSummaryFile(summaryPath);
    summaryFile.records[Object.keys(summaryFile.records)[0]].generatedBy = 'no-llm-baseline';
    writeTermSummaryFile(summaryPath, summaryFile);

    try {

      await expect(buildScriptAssets({
        outputRoot,
        summaryRoot: baselineSummaryRoot,
        bundleWidget: false,
      })).rejects.toThrow('baseline term summary');
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
      fs.rmSync(baselineSummaryRoot, { recursive: true, force: true });
    }
  });

  it('rejects stale term summaries before writing term-index assets', async () => {
    const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-'));
    const staleSummaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-summary-stale-'));
    fs.cpSync(summaryRoot, staleSummaryRoot, { recursive: true });
    const summaryPath = catalogSeriesPath(
      TERM_INDEX_LATEST_VERSION_KEY,
      'term-summaries.json',
      staleSummaryRoot,
    );
    const summaryFile = readTermSummaryFile(summaryPath);
    const firstRecordId = Object.keys(summaryFile.records)[0];
    summaryFile.records[firstRecordId].sourceHash = `sha256:${'0'.repeat(64)}`;
    writeTermSummaryFile(summaryPath, summaryFile);

    try {
      await expect(buildScriptAssets({
        outputRoot,
        summaryRoot: staleSummaryRoot,
        bundleWidget: false,
      })).rejects.toThrow('stale term summary');
      expect(fs.existsSync(path.join(outputRoot, 'public', 'scripts', 'prod', 'latest', 'term-index'))).toBe(false);
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
      fs.rmSync(staleSummaryRoot, { recursive: true, force: true });
    }
  });
});
