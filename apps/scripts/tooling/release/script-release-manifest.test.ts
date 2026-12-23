// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  LATEST_CACHE_CONTROL,
  RELEASE_CACHE_CONTROL,
  SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
  createScriptReleaseManifest,
  decodeScriptReleaseManifest,
  decodeScriptReleaseManifestJson,
  serializeScriptReleaseManifest,
} from './script-release-manifest';

describe('script release manifest codec', () => {
  const currentManifest = createScriptReleaseManifest({
    channel: 'preview',
    releaseId: '20260716153022-a1b2c3d',
    gitSha: 'a1b2c3d4e5f6',
    generatedAt: '2026-07-16T15:30:22.000Z',
    assetOrigin: 'https://preview.scripts.example.com',
    appOrigin: 'https://preview.example.com',
  });

  it('writes the current Envelope with the Workshop reporter', () => {
    const encoded: unknown = JSON.parse(serializeScriptReleaseManifest(currentManifest));
    expect(encoded).toEqual({
      schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
      data: currentManifest,
    });
    expect(currentManifest.files.workshopSentry).toBe('daoyuan-workshop-sentry.js');
  });

  it('normalizes timestamps and origins and strips unknown fields', () => {
    const decoded = decodeScriptReleaseManifest({
      schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
      futureEnvelopeField: true,
      data: {
        ...currentManifest,
        generatedAt: '2026-07-16T23:30:22+08:00',
        assetOrigin: ' https://preview.scripts.example.com/ ',
        appOrigin: ' https://preview.example.com/ ',
        futureDataField: true,
        cache: { ...currentManifest.cache, futureCacheField: true },
        files: { ...currentManifest.files, futureFilesField: true },
      },
    });
    expect(decoded.data).toEqual(currentManifest);
  });

  it('rejects future versions, malformed JSON, incomplete pairs, and unsafe paths', () => {
    expect(() => decodeScriptReleaseManifest({
      schemaVersion: 7,
      data: currentManifest,
    })).toThrow('Failed to decode script release manifest (schemaVersion: 7).');
    expect(() => decodeScriptReleaseManifestJson('{')).toThrow(
      'Failed to decode script release manifest (schemaVersion: unreadable).',
    );
    expect(() => serializeScriptReleaseManifest({
      ...currentManifest,
      files: {
        ...currentManifest.files,
        applauseMin: undefined,
      },
    })).toThrow('must declare both applause files');
    expect(() => serializeScriptReleaseManifest({
      ...currentManifest,
      files: {
        ...currentManifest.files,
        termIndexes: ['../manifest.json', 'term-index/v52.json'],
      },
    })).toThrow();
    expect(() => serializeScriptReleaseManifest({
      ...currentManifest,
      files: { ...currentManifest.files, workshopController: undefined },
    })).toThrow('must declare all Workshop files');
    expect(() => serializeScriptReleaseManifest({
      ...currentManifest,
      files: {
        ...currentManifest.files,
        workshop: undefined, workshopMin: undefined, workshopController: undefined, workshopControllerMin: undefined,
      },
    })).toThrow('Sentry files require Workshop files');
  });
});

describe('frozen shipped manifest bytes', () => {
  const FROZEN_V1_MANIFEST_JSON =
    '{"schemaVersion":1,"channel":"prod","releaseId":"20260716153022-a1b2c3d","gitSha":"a1b2c3d4e5f6","sourceVersion":"v54","generatedAt":"2026-07-16T15:30:22.000Z","assetOrigin":"https://scripts.daoyuan.mayuworld.com","appOrigin":"https://daoyuan.mayuworld.com","cache":{"latest":"public, max-age=60, s-maxage=300, stale-while-revalidate=86400","release":"public, max-age=31536000, immutable"},"files":{"loader":"daoyuan-term-widget.js","loaderMin":"daoyuan-term-widget.min.js","runtime":"daoyuan-term-widget.runtime.js","runtimeMin":"daoyuan-term-widget.runtime.min.js","applause":"daoyuan-applause.js","applauseMin":"daoyuan-applause.min.js","workshop":"daoyuan-workshop.js","workshopMin":"daoyuan-workshop.min.js","workshopController":"daoyuan-workshop-controller.js","workshopControllerMin":"daoyuan-workshop-controller.min.js","termIndexLatest":"term-index/latest.json","termIndexes":["term-index/v49.json","term-index/v50.json","term-index/v51.json","term-index/v52.json","term-index/v53.json","term-index/v54.json"]}}';
  const FROZEN_V2_MANIFEST_JSON =
    '{"schemaVersion":2,"data":{"channel":"prod","releaseId":"20260716153022-a1b2c3d","gitSha":"a1b2c3d4e5f6","sourceVersion":"v54","generatedAt":"2026-07-16T15:30:22.000Z","assetOrigin":"https://scripts.daoyuan.mayuworld.com","appOrigin":"https://daoyuan.mayuworld.com","cache":{"latest":"public, max-age=60, s-maxage=300, stale-while-revalidate=86400","release":"public, max-age=31536000, immutable"},"files":{"loader":"daoyuan-term-widget.js","loaderMin":"daoyuan-term-widget.min.js","runtime":"daoyuan-term-widget.runtime.js","runtimeMin":"daoyuan-term-widget.runtime.min.js","applause":"daoyuan-applause.js","applauseMin":"daoyuan-applause.min.js","workshop":"daoyuan-workshop.js","workshopMin":"daoyuan-workshop.min.js","workshopController":"daoyuan-workshop-controller.js","workshopControllerMin":"daoyuan-workshop-controller.min.js","termIndexLatest":"term-index/latest.json","termIndexes":["term-index/v49.json","term-index/v50.json","term-index/v51.json","term-index/v52.json","term-index/v53.json","term-index/v54.json"]}}}';
  const FROZEN_V3_MANIFEST_JSON =
    '{"schemaVersion":3,"data":{"channel":"prod","releaseId":"20260716153022-a1b2c3d","gitSha":"a1b2c3d4e5f6","sourceVersion":"v54","generatedAt":"2026-07-16T15:30:22.000Z","assetOrigin":"https://scripts.daoyuan.mayuworld.com","appOrigin":"https://daoyuan.mayuworld.com","cache":{"latest":"public, max-age=0, must-revalidate, s-maxage=300","release":"public, max-age=31536000, immutable"},"files":{"loader":"daoyuan-term-widget.js","loaderMin":"daoyuan-term-widget.min.js","runtime":"daoyuan-term-widget.runtime.js","runtimeMin":"daoyuan-term-widget.runtime.min.js","applause":"daoyuan-applause.js","applauseMin":"daoyuan-applause.min.js","workshop":"daoyuan-workshop.js","workshopMin":"daoyuan-workshop.min.js","workshopController":"daoyuan-workshop-controller.js","workshopControllerMin":"daoyuan-workshop-controller.min.js","termIndexLatest":"term-index/latest.json","termIndexes":["term-index/v49.json","term-index/v50.json","term-index/v51.json","term-index/v52.json","term-index/v53.json","term-index/v54.json"]}}}';
  const FROZEN_V4_MANIFEST_JSON =
    '{"schemaVersion":4,"data":{"channel":"prod","releaseId":"20260716153022-a1b2c3d","gitSha":"a1b2c3d4e5f6","sourceVersion":"v54","generatedAt":"2026-07-16T15:30:22.000Z","assetOrigin":"https://scripts.daoyuan.mayuworld.com","appOrigin":"https://daoyuan.mayuworld.com","cache":{"latest":"public, max-age=0, must-revalidate, s-maxage=300","release":"public, max-age=31536000, immutable"},"files":{"loader":"daoyuan-term-widget.js","loaderMin":"daoyuan-term-widget.min.js","runtime":"daoyuan-term-widget.runtime.js","runtimeMin":"daoyuan-term-widget.runtime.min.js","applause":"daoyuan-applause.js","applauseMin":"daoyuan-applause.min.js","workshop":"daoyuan-workshop.js","workshopMin":"daoyuan-workshop.min.js","workshopController":"daoyuan-workshop-controller.js","workshopControllerMin":"daoyuan-workshop-controller.min.js","termIndexLatest":"term-index/latest.json","termIndexes":["term-index/v49.json","term-index/v50.json","term-index/v51.json","term-index/v52.json","term-index/v53.json","term-index/v54.json"]}}}';
  const FROZEN_V5_MANIFEST_JSON =
    '{"schemaVersion":5,"data":{"channel":"prod","releaseId":"20260716153022-a1b2c3d","gitSha":"a1b2c3d4e5f6","sourceVersion":"v54","generatedAt":"2026-07-16T15:30:22.000Z","assetOrigin":"https://scripts.daoyuan.mayuworld.com","appOrigin":"https://daoyuan.mayuworld.com","cache":{"latest":"public, max-age=0, must-revalidate, s-maxage=86400","release":"public, max-age=31536000, immutable"},"files":{"loader":"daoyuan-term-widget.js","loaderMin":"daoyuan-term-widget.min.js","runtime":"daoyuan-term-widget.runtime.js","runtimeMin":"daoyuan-term-widget.runtime.min.js","applause":"daoyuan-applause.js","applauseMin":"daoyuan-applause.min.js","workshop":"daoyuan-workshop.js","workshopMin":"daoyuan-workshop.min.js","workshopController":"daoyuan-workshop-controller.js","workshopControllerMin":"daoyuan-workshop-controller.min.js","termIndexLatest":"term-index/latest.json","termIndexes":["term-index/v49.json","term-index/v50.json","term-index/v51.json","term-index/v52.json","term-index/v53.json","term-index/v54.json"]}}}';

  it.each([
    [1, FROZEN_V1_MANIFEST_JSON],
    [2, FROZEN_V2_MANIFEST_JSON],
    [3, FROZEN_V3_MANIFEST_JSON],
    [4, FROZEN_V4_MANIFEST_JSON],
    [5, FROZEN_V5_MANIFEST_JSON],
  ] as const)('preserves the shipped v%i release and files under the current cache policy', (_, bytes) => {
    const decoded = decodeFrozenBytes({ decode: decodeScriptReleaseManifest }, bytes);
    expect(decoded).toMatchObject({
      schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
      data: {
        channel: 'prod',
        releaseId: '20260716153022-a1b2c3d',
        gitSha: 'a1b2c3d4e5f6',
        sourceVersion: 'v54',
        cache: { latest: LATEST_CACHE_CONTROL, release: RELEASE_CACHE_CONTROL },
        files: {
          applause: 'daoyuan-applause.js',
          workshop: 'daoyuan-workshop.js',
          termIndexLatest: 'term-index/latest.json',
          termIndexes: expect.arrayContaining(['term-index/v54.json']),
        },
      },
    });
    expect(decoded.data.files.workshopSentry).toBeUndefined();
  });
});
