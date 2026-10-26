import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { FORTUNE_DESCRIPTIONS_SCHEMA_VERSION, fortuneDescriptionsCodec } from './contracts';
import { fortuneDescriptionsPath } from './routes';

const GENERATED_AT = '2026-07-16T11:36:40.000Z';
const REVISION = `sha256:${'a'.repeat(64)}` as `sha256:${string}`;

describe('Fortune description contracts', () => {
  it('decodes the retained Fortune descriptions boundary', () => {
    const encoded = fortuneDescriptionsCodec.encode({
      sourceVersion: 'v52',
      generatedAt: GENERATED_AT,
      descriptions: [{ id: 1, description: '大吉' }],
    });

    expect(encoded.schemaVersion).toBe(FORTUNE_DESCRIPTIONS_SCHEMA_VERSION);
    expect(fortuneDescriptionsCodec.decode(encoded)).toEqual(encoded);
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 2,
      data: encoded.data,
    })).toThrow();

    const frozenFortuneDescriptionsV1Json =
      '{"schemaVersion":1,"data":{"sourceVersion":"v52","generatedAt":"2026-07-16T11:36:40.000Z","descriptions":[{"id":1,"description":"大吉"}]}}';

    expect(decodeFrozenBytes(fortuneDescriptionsCodec, frozenFortuneDescriptionsV1Json)).toEqual({
      schemaVersion: FORTUNE_DESCRIPTIONS_SCHEMA_VERSION,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: [{ id: 1, description: '大吉' }],
      },
    });
  });

  it('rejects duplicate identities and invalid timestamps', () => {
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: [
          { id: 1, description: '大吉' },
          { id: 1, description: '重复' },
        ],
      },
    })).toThrow();
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: 'not-a-date',
        descriptions: [],
      },
    })).toThrow();
  });

  it('pins retained detail URLs to their projection revision', () => {
    expect(fortuneDescriptionsPath('v51', REVISION)).toBe(
      `/api/v1/catalog/v51/fortunes/descriptions?revision=${encodeURIComponent(REVISION)}`,
    );
  });
});
