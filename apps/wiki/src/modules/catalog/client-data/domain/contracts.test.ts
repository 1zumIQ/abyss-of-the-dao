import { describe, expect, it } from 'vitest';

import {
  FORTUNE_DESCRIPTIONS_SCHEMA_VERSION,
  fortuneDescriptionsCodec,
  fortuneDescriptionsPath,
  GALLERY_SEARCH_INDEX_SCHEMA_VERSION,
  gallerySearchIndexCodec,
  gallerySearchIndexPath,
  LORE_SEARCH_INDEX_SCHEMA_VERSION,
  loreSearchIndexCodec,
  loreSearchIndexPath,
} from './contracts';

const GENERATED_AT = '2026-07-16T11:36:40.000Z';
const REVISION = `sha256:${'a'.repeat(64)}`;

describe('Wiki catalog client-data contracts', () => {
  it('encodes and decodes the current Lore search index Envelope', () => {
    const encoded = loreSearchIndexCodec.encode({
      sourceVersion: 'v52',
      generatedAt: GENERATED_AT,
      entries: [{ id: 1, searchText: '道源 lore' }],
    });

    expect(encoded.schemaVersion).toBe(LORE_SEARCH_INDEX_SCHEMA_VERSION);
    expect(loreSearchIndexCodec.decode(encoded)).toEqual(encoded);
  });

  it('encodes and decodes the current Gallery search index Envelope', () => {
    const encoded = gallerySearchIndexCodec.encode({
      sourceVersion: 'v52',
      generatedAt: GENERATED_AT,
      entries: [{ id: 1, searchText: '道源人物' }],
    });

    expect(encoded.schemaVersion).toBe(GALLERY_SEARCH_INDEX_SCHEMA_VERSION);
    expect(gallerySearchIndexCodec.decode(encoded)).toEqual(encoded);
  });

  it('encodes and decodes the current Fortune descriptions Envelope', () => {
    const encoded = fortuneDescriptionsCodec.encode({
      sourceVersion: 'v52',
      generatedAt: GENERATED_AT,
      descriptions: [{ id: 1, description: '大吉' }],
    });

    expect(encoded.schemaVersion).toBe(FORTUNE_DESCRIPTIONS_SCHEMA_VERSION);
    expect(fortuneDescriptionsCodec.decode(encoded)).toEqual(encoded);
  });

  it('strips additive fields while rejecting duplicate record ids', () => {
    expect(loreSearchIndexCodec.decode({
      schemaVersion: 1,
      futureEnvelopeField: true,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        futureDataField: true,
        entries: [{
          id: 1,
          searchText: '道源',
          futureEntryField: true,
        }],
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        entries: [{ id: 1, searchText: '道源' }],
      },
    });
    expect(gallerySearchIndexCodec.decode({
      schemaVersion: 1,
      futureEnvelopeField: true,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        futureDataField: true,
        entries: [{
          id: 2,
          searchText: '林若悠',
          futureEntryField: true,
        }],
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        entries: [{ id: 2, searchText: '林若悠' }],
      },
    });

    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: [
          { id: 7, description: '甲' },
          { id: 7, description: '乙' },
        ],
      },
    })).toThrow();
    expect(fortuneDescriptionsCodec.decode({
      schemaVersion: 1,
      futureEnvelopeField: true,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        futureDataField: true,
        descriptions: [{
          id: 1,
          description: '大吉',
          futureDescriptionField: true,
        }],
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: [{ id: 1, description: '大吉' }],
      },
    });
    expect(() => loreSearchIndexCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        entries: [
          { id: 7, searchText: '甲' },
          { id: 7, searchText: '乙' },
        ],
      },
    })).toThrow();
    expect(() => gallerySearchIndexCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        entries: [
          { id: 7, searchText: '甲' },
          { id: 7, searchText: '乙' },
        ],
      },
    })).toThrow();
  });

  it('fails closed for unknown future versions and invalid timestamps', () => {
    expect(() => loreSearchIndexCodec.decode({
      schemaVersion: 2,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        entries: [],
      },
    })).toThrow();
    expect(() => gallerySearchIndexCodec.decode({
      schemaVersion: 2,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        entries: [],
      },
    })).toThrow();
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 2,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: [],
      },
    })).toThrow();
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: '2026-07-16',
        descriptions: [],
      },
    })).toThrow();
    expect(() => loreSearchIndexCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: '2026-07-16',
        entries: [],
      },
    })).toThrow();
    expect(() => gallerySearchIndexCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: '2026-07-16',
        entries: [],
      },
    })).toThrow();
  });

  it('rejects oversized record collections and text values', () => {
    expect(() => loreSearchIndexCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        entries: Array.from({ length: 4_097 }, (_, id) => ({
          id,
          searchText: '',
        })),
      },
    })).toThrow();
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: [{
          id: 1,
          description: '道'.repeat(64 * 1_024 + 1),
        }],
      },
    })).toThrow();
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: Array.from({ length: 4_097 }, (_, id) => ({
          id,
          description: '',
        })),
      },
    })).toThrow();
    expect(() => loreSearchIndexCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        entries: [{
          id: 1,
          searchText: '道'.repeat(64 * 1_024 + 1),
        }],
      },
    })).toThrow();
    expect(() => gallerySearchIndexCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        entries: [{
          id: 1,
          searchText: '道'.repeat(64 * 1_024 + 1),
        }],
      },
    })).toThrow();
    expect(() => gallerySearchIndexCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        entries: Array.from({ length: 4_097 }, (_, id) => ({
          id,
          searchText: '',
        })),
      },
    })).toThrow();
  });

  it('rejects projections that exceed the aggregate text budget', () => {
    const oversizedText = '道'.repeat(64 * 1_024);

    expect(() => loreSearchIndexCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        entries: Array.from({ length: 9 }, (_, id) => ({
          id,
          searchText: oversizedText,
        })),
      },
    })).toThrow();
    expect(() => fortuneDescriptionsCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: Array.from({ length: 9 }, (_, id) => ({
          id,
          description: oversizedText,
        })),
      },
    })).toThrow();
    expect(() => gallerySearchIndexCodec.decode({
      schemaVersion: 1,
      data: {
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        entries: Array.from({ length: 9 }, (_, id) => ({
          id,
          searchText: oversizedText,
        })),
      },
    })).toThrow();
  });

  it('pins browser cache URLs to the content revision', () => {
    expect(loreSearchIndexPath('v52', REVISION)).toBe(
      `/api/v1/catalog/v52/lore/search-index?revision=${encodeURIComponent(REVISION)}`,
    );
    expect(fortuneDescriptionsPath('v51', REVISION)).toBe(
      `/api/v1/catalog/v51/fortunes/descriptions?revision=${encodeURIComponent(REVISION)}`,
    );
    expect(gallerySearchIndexPath('v52', REVISION)).toBe(
      `/api/v1/catalog/v52/characters/search-index?revision=${encodeURIComponent(REVISION)}`,
    );
  });
});
