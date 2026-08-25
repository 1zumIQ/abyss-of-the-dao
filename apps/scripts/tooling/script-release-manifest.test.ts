import { describe, expect, it } from 'vitest';

import {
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
      data: currentManifest,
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
      data: currentManifest,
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
      data: currentManifest,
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
      schemaVersion: 6,
      data: currentManifest,
    })).toThrow('Failed to decode script release manifest (schemaVersion: 6).');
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
  });
});
