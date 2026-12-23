// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  TERM_INDEX_SCHEMA_VERSION,
  termIndexCodec,
} from '@daoyuan/content/terms/index';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { publishScriptAssets } from './publish-script-assets';
import {
  LATEST_CACHE_CONTROL,
  RELEASE_CACHE_CONTROL,
  SCRIPT_BUNDLES,
  SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
  createScriptReleaseManifest,
  decodeScriptReleaseManifestJson,
  serializeScriptReleaseManifest,
  type ScriptReleaseManifest,
} from './script-release-manifest';
import { PREVIEW_DIAGNOSTICS_MARKER } from '@daoyuan/terms-widget/loader/preview-diagnostics/marker';
import { ScriptPublishError } from './script-publish-outcome';

const LEGACY_LATEST_CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400';

function legacyScriptReleaseManifestV1(
  channel: 'prod' | 'preview' = 'prod',
  releaseId = 'local',
) {
  return {
    schemaVersion: 1 as const,
    channel,
    releaseId,
    gitSha: releaseId === 'local' ? 'local' : 'a1b2c3d4',
    sourceVersion: 'v52' as const,
    generatedAt: '2026-07-07T00:00:00.000Z',
    assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
    appOrigin: channel === 'prod'
      ? 'https://daoyuan.mayuworld.com'
      : 'https://daoyuan-git-dev.example.vercel.app',
    cache: {
      latest: LEGACY_LATEST_CACHE_CONTROL,
      release: RELEASE_CACHE_CONTROL,
    },
    files: {
      loader: 'daoyuan-term-widget.js' as const,
      loaderMin: 'daoyuan-term-widget.min.js' as const,
      runtime: 'daoyuan-term-widget.runtime.js' as const,
      runtimeMin: 'daoyuan-term-widget.runtime.min.js' as const,
      termIndexLatest: 'term-index/latest.json' as const,
      termIndexes: ['term-index/v52.json'],
    },
  };
}

function legacyTermIndexV2(sourceVersion = 'v52') {
  return {
    schemaVersion: 2 as const,
    sourceVersion,
    generatedAt: '2026-07-07T00:00:00.000Z',
    canonicalOrigin: 'https://daoyuan.mayuworld.com',
    assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
    appOrigin: 'https://daoyuan.mayuworld.com',
    records: [],
  };
}

function legacyTermIndexV1() {
  const v2 = legacyTermIndexV2();
  return {
    schemaVersion: 1 as const,
    sourceVersion: v2.sourceVersion,
    generatedAt: v2.generatedAt,
    canonicalOrigin: v2.canonicalOrigin,
    records: v2.records,
  };
}

const packageRoots: string[] = [];

afterEach(() => {
  for (const root of packageRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function makePackageRoot(channel: 'prod' | 'preview' = 'prod'): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-publish-'));
  packageRoots.push(root);
  const packageRoot = path.join(root, 'public', 'scripts', channel, 'latest');
  fs.mkdirSync(path.join(packageRoot, 'term-index'), { recursive: true });
  const loaderMarker = channel === 'preview' ? ` ${PREVIEW_DIAGNOSTICS_MARKER}` : '';
  for (const [relativePath, contents] of Object.entries({
    'daoyuan-term-widget.js': `loader${loaderMarker}`,
    'daoyuan-term-widget.min.js': `loader min${loaderMarker}`,
    'daoyuan-term-widget.runtime.js': 'runtime',
    'daoyuan-term-widget.runtime.min.js': 'runtime min',
    'term-index/latest.json': JSON.stringify(legacyTermIndexV2()),
    'term-index/v52.json': JSON.stringify(legacyTermIndexV2()),
    'manifest.json': JSON.stringify(legacyScriptReleaseManifestV1(channel)),
  })) {
    fs.mkdirSync(path.dirname(path.join(packageRoot, relativePath)), { recursive: true });
    fs.writeFileSync(path.join(packageRoot, relativePath), contents);
  }
  return root;
}

function makeWorkshopPackageRoot(): string {
  const root = makePackageRoot();
  const packageRoot = path.join(root, 'public', 'scripts', 'prod', 'latest');
  const complete = createScriptReleaseManifest(legacyScriptReleaseManifestV1());
  const manifest = {
    ...complete,
    files: { ...complete.files, applause: undefined, applauseMin: undefined },
  };
  writePackageFiles(packageRoot, manifest);
  fs.writeFileSync(path.join(packageRoot, 'manifest.json'), serializeScriptReleaseManifest(manifest));
  return root;
}

/** The files `manifest` names, each term index holding the version its path names. */
function writePackageFiles(packageRoot: string, { files, sourceVersion }: ScriptReleaseManifest) {
  for (const relativePath of Object.values(files).flat()) {
    if (relativePath === undefined) continue;
    const version = relativePath === files.termIndexLatest ? sourceVersion : path.basename(relativePath, '.json');
    fs.writeFileSync(path.join(packageRoot, relativePath), relativePath.endsWith('.json')
      ? JSON.stringify(legacyTermIndexV2(version)) : `fixture ${relativePath}`);
  }
}

/** A complete package built when v52 was the newest catalog this checkout knows. */
function makeOlderPackageRoot(): string {
  const root = makePackageRoot();
  const packageRoot = path.join(root, 'public', 'scripts', 'prod', 'latest');
  const complete = createScriptReleaseManifest(legacyScriptReleaseManifestV1());
  const manifest: ScriptReleaseManifest = {
    ...complete,
    sourceVersion: 'v52',
    files: { ...complete.files, termIndexes: ['term-index/v51.json', 'term-index/v52.json'] },
  };
  writePackageFiles(packageRoot, manifest);
  fs.writeFileSync(path.join(packageRoot, 'manifest.json'), serializeScriptReleaseManifest(manifest));
  return root;
}

/** The publish options of an in-memory CDN, and the objects it holds. */
function memoryCdn() {
  const objects = new Map<string, Buffer>();
  const order: string[] = [];
  return {
    objects,
    order,
    options: {
      channel: 'prod' as const,
      getGitStatus: async () => '',
      uploadObject: async ({ key, bytes }: { key: string; bytes: Buffer }) => {
        objects.set(key, bytes);
        order.push(key);
      },
      downloadObject: async (key: string) => {
        const object = objects.get(key);
        if (object === undefined) throw new Error(`missing ${key}`);
        return object;
      },
      objectExists: async (key: string) => objects.has(key),
      purgeLatestPrefix: async () => undefined,
      verifyLatestPackage: async () => undefined,
    },
  };
}

function makePackageRootWithLocalhostTermIndex(channel: 'prod' | 'preview' = 'prod'): string {
  const root = makePackageRoot(channel);
  const packageRoot = path.join(root, 'public', 'scripts', channel, 'latest');
  const termIndex = {
    schemaVersion: 2,
    sourceVersion: 'v52',
    generatedAt: '2026-07-07T00:00:00.000Z',
    canonicalOrigin: 'https://daoyuan.mayuworld.com',
    assetOrigin: 'http://127.0.0.1:3000',
    appOrigin: 'http://127.0.0.1:3000',
    records: [
      {
        id: 'character:林雪',
        kind: 'character',
        title: '林雪',
        terms: ['林雪'],
        summary: '广寒宫圣女',
        href: 'http://127.0.0.1:3000/v52/characters/%E6%9E%97%E9%9B%AA',
        embedHref: 'http://127.0.0.1:3000/embed/v52/characters/%E6%9E%97%E9%9B%AA',
        priority: 10,
      },
      {
        id: 'lore:境界体系:10',
        kind: 'lore',
        title: '境界',
        terms: ['境界'],
        summary: '境界体系 · 一阶',
        href: 'http://127.0.0.1:3000/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
        embedHref: 'http://127.0.0.1:3000/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
        category: '境界体系',
        priority: 20,
      },
    ],
  };

  for (const relativePath of ['term-index/latest.json', 'term-index/v52.json']) {
    fs.writeFileSync(path.join(packageRoot, relativePath), JSON.stringify(termIndex));
  }

  return root;
}

describe('publishScriptAssets', () => {
  it('publishes an older package under its own manifest, which a later promotion can follow', async () => {
    expect(PUBLISHED_VERSION_KEYS.length).toBeGreaterThan(2);
    const outputRoot = makeOlderPackageRoot();
    const cdn = memoryCdn();
    const releaseId = '20260707153022-a1b2c3d';
    const packagePaths = [
      ...Object.values(SCRIPT_BUNDLES),
      'term-index/latest.json', 'term-index/v51.json', 'term-index/v52.json', 'manifest.json',
    ];

    await publishScriptAssets({ ...cdn.options, outputRoot, releaseId, gitSha: 'a1b2c3d4' });

    expect(cdn.order).toEqual([
      ...packagePaths.map((file) => `scripts/prod/releases/${releaseId}/${file}`),
      'policy/region-availability.json',
      ...packagePaths.map((file) => `scripts/prod/latest/${file}`),
    ]);
    for (const prefix of [`scripts/prod/releases/${releaseId}`, 'scripts/prod/latest']) {
      const { data } = decodeScriptReleaseManifestJson(cdn.objects.get(`${prefix}/manifest.json`)!.toString('utf8'));
      expect(data).toMatchObject({
        releaseId, gitSha: 'a1b2c3d4', sourceVersion: 'v52', generatedAt: '2026-07-07T00:00:00.000Z',
      });
      expect(Object.values(data.files).flat().sort()).toEqual(packagePaths.filter((file) => file !== 'manifest.json').sort());
    }

    const published = new Map([...cdn.objects].filter(([key]) => key.startsWith('scripts/prod/latest/')));
    for (const key of published.keys()) cdn.objects.delete(key);
    await publishScriptAssets({ ...cdn.options, promote: releaseId });
    expect(new Map([...cdn.objects].filter(([key]) => key.startsWith('scripts/prod/latest/')))).toEqual(published);
  });

  it.each([
    ['a versioned term index', 'term-index/v51.json', 'v52', 'v51'],
    ['the latest term index', 'term-index/latest.json', 'v51', 'v52'],
  ])('refuses a package or release whose bytes for %s hold another version', async (_, file, held, expected) => {
    const outputRoot = makeOlderPackageRoot();
    const message = `Script package term index mismatch: ${file} holds ${held}, its manifest expects ${expected}`;
    const wrong = Buffer.from(JSON.stringify(legacyTermIndexV2(held)));
    const cdn = memoryCdn();
    const releaseId = '20260707153022-a1b2c3d';
    await publishScriptAssets({ ...cdn.options, outputRoot, releaseId, gitSha: 'a1b2c3d4' });
    cdn.objects.set(`scripts/prod/releases/${releaseId}/${file}`, wrong);
    cdn.order.length = 0;

    await expect(publishScriptAssets({ ...cdn.options, promote: releaseId }))
      .rejects.toMatchObject({ phase: 'promote_read', cause: new Error(message) });
    fs.writeFileSync(path.join(outputRoot, 'public', 'scripts', 'prod', 'latest', file), wrong);
    await expect(publishScriptAssets({ ...cdn.options, outputRoot, releaseId: 'next', gitSha: 'a1b2c3d4' }))
      .rejects.toThrow(message);
    expect(cdn.order).toEqual([]);
  });

  it('refuses a package built for another channel', async () => {
    const outputRoot = makePackageRoot();
    fs.writeFileSync(
      path.join(outputRoot, 'public', 'scripts', 'prod', 'latest', 'manifest.json'),
      JSON.stringify(legacyScriptReleaseManifestV1('preview')),
    );
    const cdn = memoryCdn();
    await expect(publishScriptAssets({ ...cdn.options, outputRoot, releaseId: 'next', gitSha: 'a1b2c3d4' }))
      .rejects.toThrow('Script package channel mismatch: expected prod, received preview');
    expect(cdn.order).toEqual([]);
  });

  it('publishes and verifies the lazy Sentry module with its controllers', async () => {
    const outputRoot = makeWorkshopPackageRoot();
    const uploads = new Map<string, Buffer>();
    const verify = vi.fn(async () => undefined);
    const name = 'daoyuan-workshop-sentry.js';
    const sdkPath = path.join(outputRoot, 'public', 'scripts', 'prod', 'latest', name);
    const sdkBytes = fs.readFileSync(sdkPath);
    await publishScriptAssets({
      outputRoot,
      channel: 'prod',
      releaseId: '20260707153022-a1b2c3d',
      gitSha: 'a1b2c3d4',
      getGitStatus: async () => '',
      uploadObject: async ({ key, bytes }) => { uploads.set(key, bytes); },
      objectExists: async (key) => uploads.has(key),
      purgeLatestPrefix: async () => undefined,
      verifyLatestPackage: verify,
    });
    for (const prefix of ['scripts/prod/releases/20260707153022-a1b2c3d', 'scripts/prod/latest']) {
      expect(uploads.get(`${prefix}/${name}`)).toEqual(sdkBytes);
      const manifest = decodeScriptReleaseManifestJson(uploads.get(`${prefix}/manifest.json`)!.toString('utf8')).data;
      expect(manifest.files.workshopSentry).toBe(name);
    }
    expect(verify).toHaveBeenCalledWith(expect.objectContaining({
      files: expect.arrayContaining([expect.objectContaining({ relativePath: name, bytes: sdkBytes })]),
    }));

    fs.rmSync(sdkPath);
    const uploadMissing = vi.fn(async () => undefined);
    await expect(publishScriptAssets({
      outputRoot,
      channel: 'prod',
      releaseId: '20260707153022-a1b2c3d',
      gitSha: 'a1b2c3d4',
      getGitStatus: async () => '',
      uploadObject: uploadMissing,
    })).rejects.toThrow(name);
    expect(uploadMissing).not.toHaveBeenCalled();
  });

  it.each(['prod', 'preview'] as const)('publishes the complete %s release before its latest aliases and verifies delivery', async (channel) => {
    const outputRoot = makePackageRoot(channel);
    const uploads: Array<{ key: string; cacheControl: string; contentType: string; bytes: string }> = [];
    const deliveryEvents: string[] = [];
    const purge = vi.fn(async () => {
      deliveryEvents.push('purge');
    });
    const verifyLatestPackage = vi.fn(async () => {
      deliveryEvents.push('verify');
    });

    await publishScriptAssets({
      outputRoot,
      channel,
      ...(channel === 'preview' ? { appOrigin: 'https://preview.example.com' } : {}),
      releaseId: '20260707153022-a1b2c3d',
      gitSha: 'a1b2c3d4',
      getGitStatus: async () => '',
      uploadObject: async (upload) => {
        uploads.push({
          key: upload.key,
          cacheControl: upload.cacheControl,
          contentType: upload.contentType,
          bytes: upload.bytes.toString('utf8'),
        });
      },
      objectExists: async (key) => uploads.some((upload) => upload.key === key),
      purgeLatestPrefix: purge,
      verifyLatestPackage,
    });

    const releaseKeys = uploads
      .filter((upload) => upload.key.startsWith(`scripts/${channel}/releases/20260707153022-a1b2c3d/`))
      .map((upload) => upload.key);
    const latestKeys = uploads
      .filter((upload) => upload.key.startsWith(`scripts/${channel}/latest/`))
      .map((upload) => upload.key);

    expect(uploads.filter(({ key }) => !key.startsWith(`scripts/${channel}/`))).toEqual([{
      key: 'policy/region-availability.json',
      contentType: 'application/json; charset=utf-8',
      cacheControl: 'public, max-age=0, s-maxage=3600',
      bytes: '{}\n',
    }]);
    const firstLatest = uploads.findIndex(({ key }) => key.startsWith(`scripts/${channel}/latest/`));
    expect(uploads.slice(0, firstLatest).map(({ key }) => key)).toEqual([...releaseKeys, 'policy/region-availability.json']);
    expect(releaseKeys).toEqual(expect.arrayContaining([
      `scripts/${channel}/releases/20260707153022-a1b2c3d/daoyuan-term-widget.js`,
      `scripts/${channel}/releases/20260707153022-a1b2c3d/daoyuan-term-widget.min.js`,
      `scripts/${channel}/releases/20260707153022-a1b2c3d/daoyuan-term-widget.runtime.js`,
      `scripts/${channel}/releases/20260707153022-a1b2c3d/daoyuan-term-widget.runtime.min.js`,
      `scripts/${channel}/releases/20260707153022-a1b2c3d/term-index/latest.json`,
      `scripts/${channel}/releases/20260707153022-a1b2c3d/term-index/v52.json`,
      `scripts/${channel}/releases/20260707153022-a1b2c3d/manifest.json`,
    ]));
    expect(latestKeys).toEqual(expect.arrayContaining([
      `scripts/${channel}/latest/daoyuan-term-widget.js`,
      `scripts/${channel}/latest/daoyuan-term-widget.min.js`,
      `scripts/${channel}/latest/daoyuan-term-widget.runtime.js`,
      `scripts/${channel}/latest/daoyuan-term-widget.runtime.min.js`,
      `scripts/${channel}/latest/term-index/latest.json`,
      `scripts/${channel}/latest/term-index/v52.json`,
      `scripts/${channel}/latest/manifest.json`,
    ]));
    expect(uploads.find((upload) => upload.key.includes('/releases/'))?.cacheControl).toBe(RELEASE_CACHE_CONTROL);
    expect(uploads.find((upload) => upload.key.includes('/latest/'))?.cacheControl).toBe(LATEST_CACHE_CONTROL);
    expect(uploads.find((upload) => upload.key.endsWith('.js'))?.contentType).toBe('application/javascript; charset=utf-8');
    expect(uploads.find((upload) => upload.key.endsWith('.json'))?.contentType).toBe('application/json; charset=utf-8');
    const uploadedManifestSource = uploads.find((upload) => (
      upload.key === `scripts/${channel}/latest/manifest.json`
    ))?.bytes ?? 'null';
    expect(JSON.parse(uploadedManifestSource)).toMatchObject({
      schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
      data: {
        channel,
        releaseId: '20260707153022-a1b2c3d',
      },
    });
    expect(decodeScriptReleaseManifestJson(uploadedManifestSource).data.gitSha).toBe('a1b2c3d4');
    expect(purge).toHaveBeenCalledWith(channel);
    expect(verifyLatestPackage).toHaveBeenCalledWith(expect.objectContaining({
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      channel,
      files: expect.arrayContaining([
        expect.objectContaining({ relativePath: 'daoyuan-term-widget.min.js' }),
        expect.objectContaining({ relativePath: 'manifest.json' }),
      ]),
    }));
    expect(deliveryEvents).toEqual(['purge', 'verify']);
  });

  it('rejects an unknown local manifest version before uploading any object', async () => {
    const outputRoot = makePackageRoot();
    const uploadObject = vi.fn(async () => undefined);
    const manifestPath = path.join(outputRoot, 'public', 'scripts', 'prod', 'latest', 'manifest.json');
    const manifest = decodeScriptReleaseManifestJson(fs.readFileSync(manifestPath, 'utf8'));
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({ ...manifest, schemaVersion: 99 }),
    );

    await expect(publishScriptAssets({
      outputRoot,
      channel: 'prod',
      releaseId: '20260707153022-a1b2c3d',
      gitSha: 'a1b2c3d4',
      getGitStatus: async () => '',
      uploadObject,
    })).rejects.toThrow('schemaVersion: 99');

    expect(uploadObject).not.toHaveBeenCalled();
  });

  it('rejects a preview package that does not contain the diagnostic loader variant', async () => {
    const outputRoot = makePackageRoot('preview');
    const packageRoot = path.join(outputRoot, 'public', 'scripts', 'preview', 'latest');
    fs.writeFileSync(path.join(packageRoot, 'daoyuan-term-widget.min.js'), 'plain loader');
    const uploadObject = vi.fn(async () => undefined);

    await expect(publishScriptAssets({
      outputRoot,
      channel: 'preview',
      appOrigin: 'https://preview.example.com',
      uploadObject,
    })).rejects.toThrow('Preview Term Widget loader is missing diagnostics');
    expect(uploadObject).not.toHaveBeenCalled();
  });

  it('rewrites uploaded term index origins and same-site record URLs to the publish-time origins', async () => {
    const outputRoot = makePackageRootWithLocalhostTermIndex();
    const uploads = new Map<string, string>();

    await publishScriptAssets({
      outputRoot,
      channel: 'prod',
      appOrigin: 'https://daoyuan.mayuworld.com',
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      releaseId: '20260707153022-a1b2c3d',
      gitSha: 'a1b2c3d4',
      getGitStatus: async () => '',
      uploadObject: async (upload) => {
        uploads.set(upload.key, upload.bytes.toString('utf8'));
      },
      objectExists: async (key) => uploads.has(key),
      purgeLatestPrefix: async () => undefined,
      verifyLatestPackage: async () => undefined,
    });

    const latestIndexSource = uploads.get('scripts/prod/latest/term-index/latest.json') ?? 'null';
    const latestIndex = termIndexCodec.decodeJson(latestIndexSource).data;

    expect(JSON.parse(latestIndexSource)).toMatchObject({
      schemaVersion: TERM_INDEX_SCHEMA_VERSION,
      data: {
        assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
        appOrigin: 'https://daoyuan.mayuworld.com',
      },
    });
    expect(latestIndex.records).toEqual([
      expect.objectContaining({
        href: 'https://daoyuan.mayuworld.com/v52/characters/%E6%9E%97%E9%9B%AA',
        embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA',
      }),
      expect.objectContaining({
        href: 'https://daoyuan.mayuworld.com/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
        embedHref: 'https://daoyuan.mayuworld.com/embed/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
      }),
    ]);
  });

  it('logs a dry-run plan without uploading or purging', async () => {
    const outputRoot = makePackageRoot();
    const upload = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const purge = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const logs: string[] = [];

    await publishScriptAssets({
      outputRoot,
      channel: 'prod',
      releaseId: '20260707153022-a1b2c3d',
      gitSha: 'a1b2c3d4',
      dryRun: true,
      getGitStatus: async () => '',
      uploadObject: upload,
      purgeLatestPrefix: purge,
      log: (message) => logs.push(message),
    });

    expect(upload).not.toHaveBeenCalled();
    expect(purge).not.toHaveBeenCalled();
    expect(logs).toEqual(expect.arrayContaining([
      expect.stringContaining('dry run: would upload scripts/prod/releases/20260707153022-a1b2c3d/daoyuan-term-widget.min.js'),
      expect.stringContaining('dry run: would upload scripts/prod/latest/daoyuan-term-widget.min.js'),
      expect.stringContaining('dry run: would purge prod latest prefix'),
    ]));
  });

  it('generates spec-shaped release ids from time and git sha', async () => {
    const outputRoot = makePackageRoot();
    const logs: string[] = [];

    await publishScriptAssets({
      outputRoot,
      channel: 'prod',
      dryRun: true,
      getGitStatus: async () => '',
      getGitSha: async () => 'a1b2c3d4e5f6',
      now: () => new Date('2026-07-07T15:30:22.000Z'),
      uploadObject: async () => undefined,
      purgeLatestPrefix: async () => undefined,
      log: (message) => logs.push(message),
    });

    expect(logs).toEqual(expect.arrayContaining([
      expect.stringContaining('scripts/prod/releases/20260707153022-a1b2c3d/manifest.json'),
    ]));
    expect(logs.join('\n')).not.toContain('20260707T153022');
  });

  it('rejects dirty production publishes unless explicitly allowed', async () => {
    const outputRoot = makePackageRoot();

    await expect(publishScriptAssets({
      outputRoot,
      channel: 'prod',
      releaseId: '20260707153022-a1b2c3d',
      gitSha: 'a1b2c3d4',
      getGitStatus: async () => ' M src/modules/catalog/terms/widget/example.ts',
      uploadObject: async () => undefined,
      purgeLatestPrefix: async () => undefined,
    })).rejects.toThrow('Production script publishing requires a clean Git worktree');
  });

  it('reports a partly replaced latest prefix and the unconfirmed object when an upload fails', async () => {
    const outputRoot = makePackageRoot('prod');
    const uploaded: string[] = [];
    const failure = new Error('wrangler r2 object put failed');
    const purge = vi.fn(async () => undefined);
    let latestUploads = 0;

    const error = await publishScriptAssets({
      outputRoot,
      channel: 'prod',
      releaseId: '20260707153022-a1b2c3d',
      gitSha: 'a1b2c3d4',
      getGitStatus: async () => '',
      uploadObject: async ({ key }) => {
        if (key.startsWith('scripts/prod/latest/') && ++latestUploads === 2) throw failure;
        uploaded.push(key);
      },
      objectExists: async (key) => uploaded.includes(key),
      purgeLatestPrefix: purge,
      verifyLatestPackage: async () => undefined,
    }).catch((caught: unknown) => caught);

    const releaseTotal = uploaded.filter((key) => key.startsWith('scripts/prod/releases/')).length;
    expect(error).toBeInstanceOf(ScriptPublishError);
    expect(error).toMatchObject({
      cause: failure,
      phase: 'latest_upload',
      releaseObjects: { completed: releaseTotal, total: releaseTotal },
      latestObjects: { completed: 1, total: releaseTotal },
      unconfirmedKey: expect.stringMatching(/^scripts\/prod\/latest\//u),
    });
    expect((error as Error).message).toContain('may serve a mix of releases');
    expect(purge).not.toHaveBeenCalled();
  });

  it('keeps latest unchanged when the release upload fails and states a failed purge', async () => {
    const outputRoot = makePackageRoot('prod');
    const options = {
      outputRoot,
      channel: 'prod' as const,
      releaseId: '20260707153022-a1b2c3d',
      gitSha: 'a1b2c3d4',
      getGitStatus: async () => '',
      verifyLatestPackage: async () => undefined,
    };
    await expect(publishScriptAssets({
      ...options,
      uploadObject: async () => { throw new Error('R2 unavailable'); },
    })).rejects.toMatchObject({
      phase: 'release_upload',
      releaseObjects: { completed: 0 },
      latestObjects: null,
      message: expect.stringContaining('State: scripts/prod/latest unchanged.'),
    });

    const uploaded = new Set<string>();
    await expect(publishScriptAssets({
      ...options,
      uploadObject: async ({ key }) => { uploaded.add(key); },
      objectExists: async (key) => uploaded.has(key),
      purgeLatestPrefix: async () => { throw new Error('Cloudflare purge failed: HTTP 500'); },
    })).rejects.toMatchObject({
      phase: 'cdn_purge',
      unconfirmedKey: null,
      message: expect.stringContaining('CDN purge not confirmed'),
    });
  });

  it.each([
    ['a missing manifest', 'The specified key does not exist.', /manifest not found/u],
    ['an unauthorized read', 'Authentication error [code: 10000]', /Authentication error/u],
    ['a server error', 'A request to the Cloudflare API failed. 503', /503/u],
  ])('tells %s apart when it promotes a release', async (_name, stderr, message) => {
    const uploadObject = vi.fn(async () => undefined);
    await expect(publishScriptAssets({
      channel: 'prod',
      promote: '20260707153022-a1b2c3d',
      downloadObject: () => Promise.reject(Object.assign(new Error(`Command failed: ${stderr}`), { stderr })),
      uploadObject,
      purgeLatestPrefix: async () => undefined,
      verifyLatestPackage: async () => undefined,
    })).rejects.toMatchObject({ cause: { message: expect.stringMatching(message) } });
    expect(uploadObject).not.toHaveBeenCalled();
  });

  it('promotes an immutable release to latest without reading the local package', async () => {
    const remoteObjects = new Map<string, Buffer>([
      ['scripts/prod/releases/20260707153022-a1b2c3d/manifest.json', Buffer.from(JSON.stringify(
        legacyScriptReleaseManifestV1('prod', '20260707153022-a1b2c3d'),
      ))],
      ['scripts/prod/releases/20260707153022-a1b2c3d/daoyuan-term-widget.js', Buffer.from('loader')],
      ['scripts/prod/releases/20260707153022-a1b2c3d/daoyuan-term-widget.min.js', Buffer.from('loader min')],
      ['scripts/prod/releases/20260707153022-a1b2c3d/daoyuan-term-widget.runtime.js', Buffer.from('runtime')],
      ['scripts/prod/releases/20260707153022-a1b2c3d/daoyuan-term-widget.runtime.min.js', Buffer.from('runtime min')],
      ['scripts/prod/releases/20260707153022-a1b2c3d/term-index/latest.json', Buffer.from(JSON.stringify(legacyTermIndexV1()))],
      ['scripts/prod/releases/20260707153022-a1b2c3d/term-index/v52.json', Buffer.from(JSON.stringify(legacyTermIndexV1()))],
    ]);
    const uploads: Array<{ key: string; bytes: string; cacheControl: string }> = [];
    const deliveryEvents: string[] = [];
    const purge = vi.fn(async () => {
      deliveryEvents.push('purge');
    });
    const verifyLatestPackage = vi.fn(async () => {
      deliveryEvents.push('verify');
    });

    await publishScriptAssets({
      channel: 'prod',
      promote: '20260707153022-a1b2c3d',
      downloadObject: async (key) => {
        const object = remoteObjects.get(key);
        if (!object) throw new Error(`missing ${key}`);
        return object;
      },
      objectExists: async (key) => remoteObjects.has(key),
      uploadObject: async (upload) => {
        uploads.push({
          key: upload.key,
          bytes: upload.bytes.toString('utf8'),
          cacheControl: upload.cacheControl,
        });
      },
      purgeLatestPrefix: purge,
      verifyLatestPackage,
    });

    expect(uploads.map((upload) => upload.key)).toEqual(expect.arrayContaining([
      'scripts/prod/latest/manifest.json',
      'scripts/prod/latest/daoyuan-term-widget.min.js',
      'scripts/prod/latest/term-index/v52.json',
    ]));
    expect(uploads).toContainEqual(expect.objectContaining({ key: 'policy/region-availability.json' }));
    expect(uploads.filter(({ key }) => key.startsWith('scripts/prod/latest/')).every((upload) => upload.cacheControl === LATEST_CACHE_CONTROL)).toBe(true);
    const promotedManifest = uploads.find((upload) => upload.key.endsWith('/manifest.json'))?.bytes ?? 'null';
    expect(JSON.parse(promotedManifest)).toMatchObject({
      schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
      data: {
        channel: 'prod',
        releaseId: '20260707153022-a1b2c3d',
      },
    });
    const promotedTermIndex = uploads.find((upload) => upload.key.endsWith('/term-index/v52.json'))?.bytes ?? 'null';
    expect(JSON.parse(promotedTermIndex)).toMatchObject({
      schemaVersion: TERM_INDEX_SCHEMA_VERSION,
      data: {
        assetOrigin: 'https://daoyuan.mayuworld.com',
        appOrigin: 'https://daoyuan.mayuworld.com',
      },
    });
    expect(termIndexCodec.decodeJson(promotedTermIndex).schemaVersion).toBe(TERM_INDEX_SCHEMA_VERSION);
    expect(purge).toHaveBeenCalledWith('prod');
    expect(verifyLatestPackage).toHaveBeenCalledWith(expect.objectContaining({
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      channel: 'prod',
      files: expect.arrayContaining([
        expect.objectContaining({ relativePath: 'manifest.json' }),
      ]),
    }));
    expect(deliveryEvents).toEqual(['purge', 'verify']);
  });
});
