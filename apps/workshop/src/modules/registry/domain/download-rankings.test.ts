import { describe, expect, it } from 'vitest';

import { packageDownloadCountsCodec } from './download-rankings';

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
});
