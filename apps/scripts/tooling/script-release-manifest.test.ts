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

const LEGACY_LATEST_CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400';
const FIVE_MINUTE_LATEST_CACHE_CONTROL =
  'public, max-age=0, must-revalidate, s-maxage=300';

describe('script release manifest codec', () => {
  const currentManifest = createScriptReleaseManifest({
    channel: 'preview',
    releaseId: '20260716153022-a1b2c3d',
    gitSha: 'a1b2c3d4e5f6',
    generatedAt: '2026-07-16T15:30:22.000Z',
    assetOrigin: 'https://preview.scripts.daoyuan.mayuworld.com',
    appOrigin: 'https://preview.daoyuan.mayuworld.com',
  });
  const historicalManifest = createScriptReleaseManifest({
    channel: 'preview',
    releaseId: '20260716153022-a1b2c3d',
    gitSha: 'a1b2c3d4e5f6',
    generatedAt: '2026-07-16T15:30:22.000Z',
    assetOrigin: 'https://preview.scripts.daoyuan.mayuworld.com',
    appOrigin: 'https://preview.daoyuan.mayuworld.com',
    includeWorkshopSentry: false,
  });

  it('migrates flat v1 and normalizes timestamps, origins, and unknown fields', () => {
    const decoded = decodeScriptReleaseManifest({
      schemaVersion: 1,
      ...currentManifest,
      generatedAt: '2026-07-16T23:30:22+08:00',
      assetOrigin: ' https://preview.scripts.daoyuan.mayuworld.com/ ',
      appOrigin: ' https://preview.daoyuan.mayuworld.com/ ',
      futureManifestField: true,
      cache: {
        latest: LEGACY_LATEST_CACHE_CONTROL,
        release: RELEASE_CACHE_CONTROL,
        futureCacheField: true,
      },
      files: {
        ...currentManifest.files,
        futureFilesField: true,
      },
    });

    expect(decoded).toEqual({
      schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
      data: historicalManifest,
    });
  });

  it('migrates the legacy v2 Envelope to the current cache policy', () => {
    expect(decodeScriptReleaseManifest({
      schemaVersion: 2,
      data: {
        ...currentManifest,
        cache: {
          latest: LEGACY_LATEST_CACHE_CONTROL,
          release: RELEASE_CACHE_CONTROL,
        },
      },
    })).toEqual({
      schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
      data: historicalManifest,
    });
  });

  it('migrates the previous revalidating v4 policy to the one-day Edge TTL', () => {
    expect(decodeScriptReleaseManifest({
      schemaVersion: 4,
      data: {
        ...currentManifest,
        cache: {
          latest: FIVE_MINUTE_LATEST_CACHE_CONTROL,
          release: RELEASE_CACHE_CONTROL,
        },
      },
    })).toEqual({
      schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
      data: historicalManifest,
    });
  });

  it('encodes only the current Envelope and strips additive current fields when decoding', () => {
    const encoded = JSON.parse(serializeScriptReleaseManifest(currentManifest)) as {
      schemaVersion: number;
      data: typeof currentManifest;
    };

    expect(encoded).toEqual({
      schemaVersion: SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION,
      data: currentManifest,
    });
    expect(decodeScriptReleaseManifest({
      ...encoded,
      futureEnvelopeField: true,
      data: {
        ...encoded.data,
        futureDataField: true,
        files: {
          ...encoded.data.files,
          futureFilesField: true,
        },
      },
    })).toEqual(encoded);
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
    expect(() => createScriptReleaseManifest({
      channel: 'preview',
      releaseId: 'local',
      gitSha: 'local',
      generatedAt: '2026-07-16T15:30:22.000Z',
      assetOrigin: 'https://preview.scripts.daoyuan.mayuworld.com',
      appOrigin: 'https://preview.daoyuan.mayuworld.com',
      includeWorkshop: false,
      includeWorkshopSentry: true,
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
  const FROZEN_V6_MANIFEST_JSON =
    '{"schemaVersion":6,"data":{"channel":"prod","releaseId":"20260716153022-a1b2c3d","gitSha":"a1b2c3d4e5f6","sourceVersion":"v54","generatedAt":"2026-07-16T15:30:22.000Z","assetOrigin":"https://scripts.daoyuan.mayuworld.com","appOrigin":"https://daoyuan.mayuworld.com","files":{"loader":"daoyuan-term-widget.js","loaderMin":"daoyuan-term-widget.min.js","runtime":"daoyuan-term-widget.runtime.js","runtimeMin":"daoyuan-term-widget.runtime.min.js","workshop":"daoyuan-workshop.js","workshopMin":"daoyuan-workshop.min.js","workshopController":"daoyuan-workshop-controller.js","workshopControllerMin":"daoyuan-workshop-controller.min.js","workshopSentry":"daoyuan-workshop-sentry.js","termIndexLatest":"term-index/latest.json","termIndexes":["term-index/v54.json"]},"cache":{"latest":"public, max-age=0, must-revalidate, s-maxage=86400","release":"public, max-age=31536000, immutable"}}}';

  function expectDecodedCurrentManifest(decoded: {
    schemaVersion: number;
    data: {
      channel: string;
      cache: { latest: string; release: string };
      files: { applause?: string; termIndexLatest: string; termIndexes: string[] };
    };
  }): void {
    expect(decoded.schemaVersion).toBe(SCRIPT_RELEASE_MANIFEST_SCHEMA_VERSION);
    expect(decoded.data.channel).toBe('prod');
    expect(decoded.data.cache).toEqual({
      latest: LATEST_CACHE_CONTROL,
      release: RELEASE_CACHE_CONTROL,
    });
    expect(decoded.data.files.termIndexLatest).toBe('term-index/latest.json');
    expect(decoded.data.files.termIndexes).toContain('term-index/v54.json');
    expect(decoded.data.files.applause).toBe('daoyuan-applause.js');
  }

  it('keeps the shipped flat v1 bytes decodable and upgrades the legacy latest policy', () => {
    expectDecodedCurrentManifest(
      decodeFrozenBytes({ decode: decodeScriptReleaseManifest }, FROZEN_V1_MANIFEST_JSON),
    );
  });

  it('keeps the shipped v2 Envelope bytes decodable and upgrades the legacy latest policy', () => {
    expectDecodedCurrentManifest(
      decodeFrozenBytes({ decode: decodeScriptReleaseManifest }, FROZEN_V2_MANIFEST_JSON),
    );
  });

  it('keeps the shipped v3 Envelope bytes decodable and extends the Edge TTL', () => {
    expectDecodedCurrentManifest(
      decodeFrozenBytes({ decode: decodeScriptReleaseManifest }, FROZEN_V3_MANIFEST_JSON),
    );
  });

  it('keeps the shipped v4 Envelope bytes decodable and extends the Edge TTL', () => {
    expectDecodedCurrentManifest(
      decodeFrozenBytes({ decode: decodeScriptReleaseManifest }, FROZEN_V4_MANIFEST_JSON),
    );
  });

  it('keeps shipped v5 bytes decodable without inventing a reporter asset', () => {
    const decoded = decodeFrozenBytes({ decode: decodeScriptReleaseManifest }, FROZEN_V5_MANIFEST_JSON);
    expectDecodedCurrentManifest(decoded);
    expect(decoded.data.files.workshopSentry).toBeUndefined();
  });

  it('decodes fixed v6 bytes with the deferred reporter asset', () => {
    const decoded = decodeFrozenBytes({ decode: decodeScriptReleaseManifest }, FROZEN_V6_MANIFEST_JSON);
    expect(decoded.schemaVersion).toBe(6);
    expect(decoded.data.files).toMatchObject({
      workshopSentry: 'daoyuan-workshop-sentry.js',
    });
  });
});
