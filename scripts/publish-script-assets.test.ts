import { jest } from '@jest/globals';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  LATEST_CACHE_CONTROL,
  RELEASE_CACHE_CONTROL,
  parsePublishScriptArgs,
  publishScriptAssets,
} from './publish-script-assets';

function makePackageRoot(channel: 'prod' | 'preview' = 'prod'): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-script-publish-'));
  const packageRoot = path.join(root, 'public', 'scripts', channel, 'latest');
  fs.mkdirSync(path.join(packageRoot, 'term-index'), { recursive: true });
  for (const [relativePath, contents] of Object.entries({
    'daoyuan-term-widget.js': 'loader',
    'daoyuan-term-widget.min.js': 'loader min',
    'daoyuan-term-widget.runtime.js': 'runtime',
    'daoyuan-term-widget.runtime.min.js': 'runtime min',
    'term-index/latest.json': '{"schemaVersion":2,"sourceVersion":"v52","records":[]}',
    'term-index/v52.json': '{"schemaVersion":2,"sourceVersion":"v52","records":[]}',
    'manifest.json': JSON.stringify({
      schemaVersion: 1,
      channel,
      releaseId: 'local',
      gitSha: 'local',
      sourceVersion: 'v52',
      generatedAt: '2026-07-07T00:00:00.000Z',
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      appOrigin: channel === 'prod'
        ? 'https://daoyuan.mayuworld.com'
        : 'https://daoyuan-git-dev.example.vercel.app',
      cache: {
        latest: LATEST_CACHE_CONTROL,
        release: RELEASE_CACHE_CONTROL,
      },
      files: {
        loader: 'daoyuan-term-widget.js',
        loaderMin: 'daoyuan-term-widget.min.js',
        runtime: 'daoyuan-term-widget.runtime.js',
        runtimeMin: 'daoyuan-term-widget.runtime.min.js',
        termIndexLatest: 'term-index/latest.json',
        termIndexes: ['term-index/v52.json'],
      },
    }),
  })) {
    fs.mkdirSync(path.dirname(path.join(packageRoot, relativePath)), { recursive: true });
    fs.writeFileSync(path.join(packageRoot, relativePath), contents);
  }
  return root;
}

describe('parsePublishScriptArgs', () => {
  it('requires an explicit preview app origin', () => {
    expect(() => parsePublishScriptArgs(['--channel', 'preview'])).toThrow(
      'Preview script publishing requires --app-origin',
    );
  });

  it('parses production promote and purge escape hatch flags', () => {
    expect(parsePublishScriptArgs([
      '--channel',
      'prod',
      '--promote',
      '20260707153022-a1b2c3d',
      '--no-purge',
      '--allow-dirty',
    ])).toMatchObject({
      channel: 'prod',
      promote: '20260707153022-a1b2c3d',
      purge: false,
      allowDirty: true,
    });
  });
});

describe('publishScriptAssets', () => {
  it('uploads a complete release package before updating channel latest and purging latest', async () => {
    const outputRoot = makePackageRoot();
    const uploads: Array<{ key: string; cacheControl: string; contentType: string; bytes: string }> = [];
    const purge = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);

    try {
      await publishScriptAssets({
        outputRoot,
        channel: 'prod',
        releaseId: '20260707153022-a1b2c3d',
        gitSha: 'a1b2c3d4',
        purge: true,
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
      });
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }

    const releaseKeys = uploads
      .filter((upload) => upload.key.startsWith('scripts/prod/releases/20260707153022-a1b2c3d/'))
      .map((upload) => upload.key);
    const latestKeys = uploads
      .filter((upload) => upload.key.startsWith('scripts/prod/latest/'))
      .map((upload) => upload.key);

    expect(releaseKeys).toEqual(expect.arrayContaining([
      'scripts/prod/releases/20260707153022-a1b2c3d/daoyuan-term-widget.js',
      'scripts/prod/releases/20260707153022-a1b2c3d/daoyuan-term-widget.min.js',
      'scripts/prod/releases/20260707153022-a1b2c3d/daoyuan-term-widget.runtime.js',
      'scripts/prod/releases/20260707153022-a1b2c3d/daoyuan-term-widget.runtime.min.js',
      'scripts/prod/releases/20260707153022-a1b2c3d/term-index/latest.json',
      'scripts/prod/releases/20260707153022-a1b2c3d/term-index/v52.json',
      'scripts/prod/releases/20260707153022-a1b2c3d/manifest.json',
    ]));
    expect(latestKeys).toEqual(expect.arrayContaining([
      'scripts/prod/latest/daoyuan-term-widget.js',
      'scripts/prod/latest/daoyuan-term-widget.min.js',
      'scripts/prod/latest/daoyuan-term-widget.runtime.js',
      'scripts/prod/latest/daoyuan-term-widget.runtime.min.js',
      'scripts/prod/latest/term-index/latest.json',
      'scripts/prod/latest/term-index/v52.json',
      'scripts/prod/latest/manifest.json',
    ]));
    expect(uploads.find((upload) => upload.key.includes('/releases/'))?.cacheControl).toBe(RELEASE_CACHE_CONTROL);
    expect(uploads.find((upload) => upload.key.includes('/latest/'))?.cacheControl).toBe(LATEST_CACHE_CONTROL);
    expect(uploads.find((upload) => upload.key.endsWith('.js'))?.contentType).toBe('application/javascript; charset=utf-8');
    expect(uploads.find((upload) => upload.key.endsWith('.json'))?.contentType).toBe('application/json; charset=utf-8');
    expect(purge).toHaveBeenCalledWith('prod');
  });

  it('updates only the preview channel and can skip purge', async () => {
    const outputRoot = makePackageRoot('preview');
    const uploads: Array<{ key: string; cacheControl: string }> = [];
    const purge = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);

    try {
      await publishScriptAssets({
        outputRoot,
        channel: 'preview',
        appOrigin: 'https://daoyuan-git-dev.example.vercel.app',
        releaseId: '20260707153022-a1b2c3d',
        gitSha: 'a1b2c3d4',
        purge: false,
        uploadObject: async (upload) => {
          uploads.push({
            key: upload.key,
            cacheControl: upload.cacheControl,
          });
        },
        objectExists: async (key) => uploads.some((upload) => upload.key === key),
        purgeLatestPrefix: purge,
      });
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }

    expect(uploads).toHaveLength(14);
    expect(uploads.every((upload) => upload.key.startsWith('scripts/preview/'))).toBe(true);
    expect(uploads.some((upload) => upload.key.startsWith('scripts/prod/'))).toBe(false);
    expect(purge).not.toHaveBeenCalled();
  });

  it('logs a dry-run plan without uploading or purging', async () => {
    const outputRoot = makePackageRoot();
    const upload = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const purge = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const logs: string[] = [];

    try {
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
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }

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

    try {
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
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }

    expect(logs).toEqual(expect.arrayContaining([
      expect.stringContaining('scripts/prod/releases/20260707153022-a1b2c3d/manifest.json'),
    ]));
    expect(logs.join('\n')).not.toContain('20260707T153022');
  });

  it('rejects dirty production publishes unless explicitly allowed', async () => {
    const outputRoot = makePackageRoot();

    try {
      await expect(publishScriptAssets({
        outputRoot,
        channel: 'prod',
        releaseId: '20260707153022-a1b2c3d',
        gitSha: 'a1b2c3d4',
        getGitStatus: async () => ' M src/widget/example.ts',
        uploadObject: async () => undefined,
        purgeLatestPrefix: async () => undefined,
      })).rejects.toThrow('Production script publishing requires a clean Git worktree');
    } finally {
      fs.rmSync(outputRoot, { recursive: true, force: true });
    }
  });

  it('promotes an immutable release to latest without reading the local package', async () => {
    const remoteObjects = new Map<string, Buffer>([
      ['scripts/prod/releases/20260707153022-a1b2c3d/manifest.json', Buffer.from(JSON.stringify({
        files: {
          loader: 'daoyuan-term-widget.js',
          loaderMin: 'daoyuan-term-widget.min.js',
          runtime: 'daoyuan-term-widget.runtime.js',
          runtimeMin: 'daoyuan-term-widget.runtime.min.js',
          termIndexLatest: 'term-index/latest.json',
          termIndexes: ['term-index/v52.json'],
        },
      }))],
      ['scripts/prod/releases/20260707153022-a1b2c3d/daoyuan-term-widget.js', Buffer.from('loader')],
      ['scripts/prod/releases/20260707153022-a1b2c3d/daoyuan-term-widget.min.js', Buffer.from('loader min')],
      ['scripts/prod/releases/20260707153022-a1b2c3d/daoyuan-term-widget.runtime.js', Buffer.from('runtime')],
      ['scripts/prod/releases/20260707153022-a1b2c3d/daoyuan-term-widget.runtime.min.js', Buffer.from('runtime min')],
      ['scripts/prod/releases/20260707153022-a1b2c3d/term-index/latest.json', Buffer.from('{}')],
      ['scripts/prod/releases/20260707153022-a1b2c3d/term-index/v52.json', Buffer.from('{}')],
    ]);
    const uploads: Array<{ key: string; bytes: string; cacheControl: string }> = [];
    const purge = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);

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
    });

    expect(uploads.map((upload) => upload.key)).toEqual(expect.arrayContaining([
      'scripts/prod/latest/manifest.json',
      'scripts/prod/latest/daoyuan-term-widget.min.js',
      'scripts/prod/latest/term-index/v52.json',
    ]));
    expect(uploads.every((upload) => upload.cacheControl === LATEST_CACHE_CONTROL)).toBe(true);
    expect(purge).toHaveBeenCalledWith('prod');
  });
});
