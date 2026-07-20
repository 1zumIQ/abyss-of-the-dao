import { describe, expect, it } from 'vitest';
import {
  favoriteListStorageCodec,
  portraitStorageCodec,
  versionStorageCodec,
} from '@/modules/catalog/preferences/domain';

describe('preference storage codecs', () => {
  it('normalizes legacy values and writes only envelopes', () => {
    expect(favoriteListStorageCodec.decode(['林若悠', 1, '乔梦玉'])).toEqual({
      schemaVersion: 1,
      data: ['林若悠', '乔梦玉'],
    });
    expect(versionStorageCodec.decode(' V50 ')).toEqual({ schemaVersion: 1, data: 'v50' });
    expect(portraitStorageCodec.decode(' FEMALE ')).toEqual({ schemaVersion: 1, data: 'female' });
    expect(versionStorageCodec.encode('v51')).toEqual({ schemaVersion: 1, data: 'v51' });
  });

  it('strips additive current fields and rejects future versions', () => {
    expect(favoriteListStorageCodec.decode({
      schemaVersion: 1,
      futureRoot: true,
      data: ['林若悠'],
    })).toEqual({ schemaVersion: 1, data: ['林若悠'] });
    expect(favoriteListStorageCodec.safeDecode({
      schemaVersion: 2,
      data: ['林若悠'],
    }).success).toBe(false);
  });
});
