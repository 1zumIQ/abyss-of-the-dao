import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes, safeDecodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  favoriteListStorageCodec,
  imagePreferencesStorageCodec,
  portraitStorageCodec,
  versionStorageCodec,
} from './preference-storage-codecs';

describe('preference storage codecs', () => {
  it('decodes the shipped legacy scalar and v1 favorite-list bytes as frozen literals', () => {
    // Frozen bytes of the pre-envelope localStorage writer and the v1 envelope writer.
    const frozenFavoriteListLegacyBytes = '["云无羁",1,true]';
    const frozenFavoriteListV1Json = '{"schemaVersion":1,"data":["云无羁","韩立"]}';

    expect(decodeFrozenBytes(favoriteListStorageCodec, frozenFavoriteListLegacyBytes)).toEqual({
      schemaVersion: 1,
      data: ['云无羁'],
    });
    expect(decodeFrozenBytes(favoriteListStorageCodec, frozenFavoriteListV1Json)).toEqual({
      schemaVersion: 1,
      data: ['云无羁', '韩立'],
    });
    expect(safeDecodeFrozenBytes(
      favoriteListStorageCodec,
      '{"schemaVersion":2,"data":["云无羁"]}',
    ).success).toBe(false);
  });

  it('decodes the shipped legacy scalar and v1 version bytes as frozen literals', () => {
    const frozenVersionLegacyBytes = '"v51"';
    const frozenVersionV1Json = '{"schemaVersion":1,"data":"v54"}';

    expect(decodeFrozenBytes(versionStorageCodec, frozenVersionLegacyBytes)).toEqual({
      schemaVersion: 1,
      data: 'v51',
    });
    expect(decodeFrozenBytes(versionStorageCodec, frozenVersionV1Json)).toEqual({
      schemaVersion: 1,
      data: 'v54',
    });
    expect(safeDecodeFrozenBytes(versionStorageCodec, '{"schemaVersion":2,"data":"v54"}').success)
      .toBe(false);
  });

  it('decodes every shipped portrait branch (legacy variant, v1, v2, v3) as frozen literals', () => {
    const frozenPortraitLegacyBytes = '"special"';
    const frozenPortraitV1Json = '{"schemaVersion":1,"data":"female"}';
    const frozenPortraitV2Json = '{"schemaVersion":2,"data":"male"}';
    const frozenPortraitV3Json = '{"schemaVersion":3,"data":{"female":true,"special":true}}';

    expect(decodeFrozenBytes(portraitStorageCodec, frozenPortraitLegacyBytes)).toEqual({
      schemaVersion: 3,
      data: { female: false, special: true },
    });
    expect(decodeFrozenBytes(portraitStorageCodec, frozenPortraitV1Json)).toEqual({
      schemaVersion: 3,
      data: { female: true, special: false },
    });
    expect(decodeFrozenBytes(portraitStorageCodec, frozenPortraitV2Json)).toEqual({
      schemaVersion: 3,
      data: { female: false, special: false },
    });
    expect(decodeFrozenBytes(portraitStorageCodec, '{"schemaVersion":2,"data":"special"}')).toEqual({
      schemaVersion: 3,
      data: { female: false, special: true },
    });
    expect(decodeFrozenBytes(portraitStorageCodec, frozenPortraitV3Json)).toEqual({
      schemaVersion: 3,
      data: { female: true, special: true },
    });
    expect(safeDecodeFrozenBytes(portraitStorageCodec, '{"schemaVersion":4,"data":{"female":true,"special":true}}').success)
      .toBe(false);
  });

  it('decodes the shipped v1 image preference bytes as a frozen literal', () => {
    const frozenImagePreferencesV1Json = '{"schemaVersion":1,"data":{"nai":true,"real":false}}';

    expect(decodeFrozenBytes(imagePreferencesStorageCodec, frozenImagePreferencesV1Json)).toEqual({
      schemaVersion: 1,
      data: { nai: true, real: false },
    });
    expect(safeDecodeFrozenBytes(
      imagePreferencesStorageCodec,
      '{"schemaVersion":2,"data":{"nai":true,"real":false}}',
    ).success).toBe(false);
  });

  it('normalizes legacy scalar preferences and emits current envelopes', () => {
    expect(versionStorageCodec.decode(' V50 ')).toEqual({ schemaVersion: 1, data: 'v50' });
    expect(portraitStorageCodec.decode(' FEMALE ')).toEqual({
      schemaVersion: 3,
      data: { female: true, special: false },
    });
    expect(versionStorageCodec.encode('v51')).toEqual({ schemaVersion: 1, data: 'v51' });
    expect(portraitStorageCodec.encode({ female: true, special: true })).toEqual({
      schemaVersion: 3,
      data: { female: true, special: true },
    });
    expect(imagePreferencesStorageCodec.encode({ nai: false, real: true })).toEqual({
      schemaVersion: 1,
      data: { nai: false, real: true },
    });
  });

  it('strips additive fields from supported preference envelopes', () => {
    expect(favoriteListStorageCodec.decode({
      schemaVersion: 1, futureRoot: true, data: ['林若悠'],
    })).toEqual({ schemaVersion: 1, data: ['林若悠'] });
    expect(portraitStorageCodec.decode({
      schemaVersion: 3, futureRoot: true,
      data: { female: true, special: true, futurePreference: true },
    })).toEqual({ schemaVersion: 3, data: { female: true, special: true } });
    expect(imagePreferencesStorageCodec.decode({
      schemaVersion: 1, futureRoot: true,
      data: { nai: true, real: false, futurePreference: true },
    })).toEqual({ schemaVersion: 1, data: { nai: true, real: false } });
  });

  it.each([
    { nai: true },
    'nai',
    { schemaVersion: 1, data: { nai: true } },
  ])('rejects incomplete image preferences: %j', (value) => {
    expect(imagePreferencesStorageCodec.safeDecode(value).success).toBe(false);
  });
});
