import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { TERM_INDEX_SCHEMA_VERSION, termIndexCodec } from './term-index-codec';

describe('term index frozen-byte conformance', () => {
  it('migrates frozen flat v1 bytes and derives asset/app origins from canonicalOrigin', () => {
    // Frozen bytes of the shipped flat v1 writer (schema-evolution.md §7.2).
    const frozenV1FlatBytes = '{"schemaVersion":1,"sourceVersion":"v52","generatedAt":"2026-07-06T00:00:00Z","canonicalOrigin":"https://daoyuan.mayuworld.com","records":[{"id":"character:林雪","kind":"character","title":"林雪","terms":["林雪"],"summary":"广寒宫圣女，天资极高。","href":"https://preview.daoyuan.example.com/v52/characters/%E6%9E%97%E9%9B%AA","embedHref":"https://preview.daoyuan.example.com/embed/v52/characters/%E6%9E%97%E9%9B%AA"}]}';
    expect(decodeFrozenBytes(termIndexCodec, frozenV1FlatBytes)).toEqual({
      schemaVersion: TERM_INDEX_SCHEMA_VERSION,
      data: {
        sourceVersion: 'v52',
        generatedAt: '2026-07-06T00:00:00.000Z',
        canonicalOrigin: 'https://daoyuan.mayuworld.com',
        assetOrigin: 'https://daoyuan.mayuworld.com',
        appOrigin: 'https://daoyuan.mayuworld.com',
        records: [{
          id: 'character:林雪',
          kind: 'character',
          title: '林雪',
          terms: ['林雪'],
          summary: '广寒宫圣女，天资极高。',
          href: 'https://preview.daoyuan.example.com/v52/characters/%E6%9E%97%E9%9B%AA',
          embedHref: 'https://preview.daoyuan.example.com/embed/v52/characters/%E6%9E%97%E9%9B%AA',
        }],
      },
    });
  });

  it('migrates frozen flat v2 bytes and normalizes timestamps and origins', () => {
    // Frozen bytes of the shipped flat v2 writer (schema-evolution.md §7.2).
    const frozenV2FlatBytes = '{"schemaVersion":2,"sourceVersion":"v52","generatedAt":"2026-07-06T08:00:00+08:00","canonicalOrigin":"https://daoyuan.mayuworld.com/","assetOrigin":"https://cdn.daoyuan.mayuworld.com","appOrigin":"https://preview.daoyuan.example.com/","records":[]}';
    const decoded = decodeFrozenBytes(termIndexCodec, frozenV2FlatBytes);

    expect(decoded.schemaVersion).toBe(TERM_INDEX_SCHEMA_VERSION);
    expect(decoded.data.generatedAt).toBe('2026-07-06T00:00:00.000Z');
    expect(decoded.data.canonicalOrigin).toBe('https://daoyuan.mayuworld.com');
    expect(decoded.data.assetOrigin).toBe('https://cdn.daoyuan.mayuworld.com');
    expect(decoded.data.appOrigin).toBe('https://preview.daoyuan.example.com');
    expect(decoded.data.records).toEqual([]);
  });

  it('reads the frozen v3 envelope bytes unchanged', () => {
    const frozenV3EnvelopeBytes = '{"schemaVersion":3,"data":{"sourceVersion":"v52","generatedAt":"2026-07-06T00:00:00.000Z","canonicalOrigin":"https://daoyuan.mayuworld.com","assetOrigin":"https://cdn.daoyuan.mayuworld.com","appOrigin":"https://preview.daoyuan.example.com","records":[]}}';
    expect(decodeFrozenBytes(termIndexCodec, frozenV3EnvelopeBytes))
      .toEqual(JSON.parse(frozenV3EnvelopeBytes));
  });
});
