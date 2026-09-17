import { describe, expect, it } from 'vitest';

import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  downloadRankingPageCodec,
  downloadRankingSnapshotCodec,
  packageDownloadCountCodec,
  packageDownloadCountsCodec,
} from './download-rankings';

describe('download ranking codecs', () => {
  it('strips same-version additions from batch count envelopes', () => {
    const asOf = '2026-08-23T00:00:00.000Z';
    const packageId = 'dlc:daoyuan.alpha';

    expect(packageDownloadCountsCodec.decode({
      schemaVersion: 1,
      data: {
        asOf,
        items: [{
          packageId,
          downloadCount: 4,
          optionalItemField: 'ignored',
        }],
        optionalDataField: 'ignored',
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        asOf,
        items: [{ packageId, downloadCount: 4 }],
      },
    });
  });

  it('reads the shipped V1 download bytes frozen at the release reader', () => {
    // Frozen bytes of the e693288 download rankings writers. Every lineage is
    // single-version, so each fixture pins the current reader against its
    // shipped byte shape.
    expect(decodeFrozenBytes(
      downloadRankingPageCodec,
      '{"schemaVersion":1,"data":{"asOf":"2026-08-23T00:00:00.000Z","pn":1,"ps":30,"totalItems":2,"items":[{"rank":1,"packageId":"dlc:daoyuan.alpha","downloadCount":4},{"rank":2,"packageId":"dlc:daoyuan.beta","downloadCount":2}]}}',
    ).data).toEqual({
      asOf: '2026-08-23T00:00:00.000Z',
      pn: 1,
      ps: 30,
      totalItems: 2,
      items: [
        { rank: 1, packageId: 'dlc:daoyuan.alpha', downloadCount: 4 },
        { rank: 2, packageId: 'dlc:daoyuan.beta', downloadCount: 2 },
      ],
    });

    expect(decodeFrozenBytes(
      packageDownloadCountsCodec,
      '{"schemaVersion":1,"data":{"asOf":"2026-08-23T00:00:00.000Z","items":[{"packageId":"dlc:daoyuan.alpha","downloadCount":4},{"packageId":"dlc:daoyuan.beta","downloadCount":2}]}}',
    ).data).toEqual({
      asOf: '2026-08-23T00:00:00.000Z',
      items: [
        { packageId: 'dlc:daoyuan.alpha', downloadCount: 4 },
        { packageId: 'dlc:daoyuan.beta', downloadCount: 2 },
      ],
    });

    expect(decodeFrozenBytes(
      packageDownloadCountCodec,
      '{"schemaVersion":1,"data":{"asOf":"2026-08-23T00:00:00.000Z","packageId":"dlc:daoyuan.alpha","downloadCount":4}}',
    ).data).toEqual({
      asOf: '2026-08-23T00:00:00.000Z',
      packageId: 'dlc:daoyuan.alpha',
      downloadCount: 4,
    });

    expect(decodeFrozenBytes(
      downloadRankingSnapshotCodec,
      '{"schemaVersion":1,"data":{"asOf":"2026-08-23T00:00:00.000Z","registryIdentity":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","rankedItems":[{"packageId":"dlc:daoyuan.alpha","downloadCount":4},{"packageId":"dlc:daoyuan.beta","downloadCount":2}],"visiblePackageCounts":{"dlc:daoyuan.alpha":4,"dlc:daoyuan.beta":2}}}',
    ).data).toEqual({
      asOf: '2026-08-23T00:00:00.000Z',
      registryIdentity: 'c'.repeat(64),
      rankedItems: [
        { packageId: 'dlc:daoyuan.alpha', downloadCount: 4 },
        { packageId: 'dlc:daoyuan.beta', downloadCount: 2 },
      ],
      visiblePackageCounts: {
        'dlc:daoyuan.alpha': 4,
        'dlc:daoyuan.beta': 2,
      },
    });

    expect(packageDownloadCountsCodec.safeDecode({
      schemaVersion: 2,
      data: { asOf: '2026-08-23T00:00:00.000Z', items: [] },
    }).success).toBe(false);
  });
});
