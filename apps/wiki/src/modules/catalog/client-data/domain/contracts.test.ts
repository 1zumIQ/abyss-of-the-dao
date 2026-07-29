import { describe, expect, it } from 'vitest';

import {
  FORTUNE_DESCRIPTIONS_SCHEMA_VERSION,
  fortuneDescriptionsCodec,
  fortuneDescriptionsPath,
} from './contracts';

const GENERATED_AT = '2026-07-16T11:36:40.000Z';
const REVISION = `sha256:${'a'.repeat(64)}`;

describe('Wiki Catalog detail projection contracts', () => {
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
