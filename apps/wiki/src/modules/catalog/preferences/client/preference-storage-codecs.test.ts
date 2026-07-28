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
    expect(portraitStorageCodec.decode(' FEMALE ')).toEqual({
      schemaVersion: 3,
      data: { female: true, special: false },
    });
    expect(versionStorageCodec.encode('v51')).toEqual({ schemaVersion: 1, data: 'v51' });
  });

  it('migrates portrait v1 and v2, writes v3 independent preferences, and rejects future versions', () => {
    expect(portraitStorageCodec.decode({
      schemaVersion: 1,
      data: 'female',
    })).toEqual({
      schemaVersion: 3,
      data: { female: true, special: false },
    });
    expect(portraitStorageCodec.decode({
      schemaVersion: 2,
      data: 'special',
    })).toEqual({
      schemaVersion: 3,
      data: { female: false, special: true },
    });
    expect(portraitStorageCodec.encode({ female: true, special: true })).toEqual({
      schemaVersion: 3,
      data: { female: true, special: true },
    });
    expect(portraitStorageCodec.decode({
      schemaVersion: 3,
      futureRoot: true,
      data: { female: true, special: true, futurePreference: true },
    })).toEqual({
      schemaVersion: 3,
      data: { female: true, special: true },
    });
    expect(portraitStorageCodec.safeDecode({
      schemaVersion: 4,
      data: { female: true, special: true },
    }).success).toBe(false);
  });

  it('strips additive current fields and rejects future versions for other preferences', () => {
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
