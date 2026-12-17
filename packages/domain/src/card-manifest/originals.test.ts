import { describe, expect, it } from 'vitest';

import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  CARD_ORIGINALS_DOCUMENT_SCHEMA_VERSION,
  cardOriginalsDocumentCodec,
  cardOriginalsPartPathname,
  decodeCardOriginalsPart,
  encodeCardOriginalsPart,
  cardOriginalsDocumentPathname,
  decodeCardOriginalsDocument,
  encodeCardOriginalsDocument,
  type CardOriginalsDocumentDataV1,
} from './originals';

const HASH = `sha256:${'ab'.repeat(32)}` as const;

const data: CardOriginalsDocumentDataV1 = {
  coreVersion: '5.6.0',
  cardManifestHash: HASH,
  originals: {
    'daoyuan.regex.slot': {
      status: 'available',
      kind: 'regex',
      content: { id: '550e8400-e29b-41d4-a716-446655440000', scriptName: 'Slot', disabled: false, trimStrings: [] },
    },
    'daoyuan.script.helper': { status: 'unavailable', kind: 'script', reason: 'unrepresentable' },
  },
};

describe('card originals document v1', () => {
  it('encodes canonical bytes that decode to the same data', () => {
    const bytes = encodeCardOriginalsDocument(data);

    expect(bytes.startsWith('{"data":{"cardManifestHash":')).toBe(true);
    expect(bytes).toBe(encodeCardOriginalsDocument(structuredClone(data)));
    expect(decodeCardOriginalsDocument(bytes)).toEqual(data);
  });

  it('reads the frozen v1 bytes of the build-time writer', () => {
    // Frozen bytes of the first card originals document writer (schema-evolution.md §7.2).
    const frozen = '{"data":{"cardManifestHash":"sha256:abababababababababababababababababababababababababababababababab","coreVersion":"5.6.0","originals":{"daoyuan.regex.slot":{"content":{"disabled":false,"id":"550e8400-e29b-41d4-a716-446655440000","scriptName":"Slot","trimStrings":[]},"kind":"regex","status":"available"},"daoyuan.script.helper":{"kind":"script","reason":"unrepresentable","status":"unavailable"}}},"schemaVersion":1}';

    const decoded = decodeFrozenBytes(cardOriginalsDocumentCodec, frozen);

    expect(decoded.schemaVersion).toBe(CARD_ORIGINALS_DOCUMENT_SCHEMA_VERSION);
    expect(decoded.data).toEqual(data);
    expect(encodeCardOriginalsDocument(decoded.data)).toBe(frozen);
  });

  it.each([
    ['a future version', { schemaVersion: 2, data }],
    ['an unknown reason', { schemaVersion: 1, data: { ...data, originals: { 'daoyuan.script.helper': { status: 'unavailable', kind: 'script', reason: 'guessed' } } } }],
    ['an available original without content', { schemaVersion: 1, data: { ...data, originals: { 'daoyuan.regex.slot': { status: 'available', kind: 'regex' } } } }],
    ['a non-object content', { schemaVersion: 1, data: { ...data, originals: { 'daoyuan.regex.slot': { status: 'available', kind: 'regex', content: [] } } } }],
    ['an entry ID that is not built-in', { schemaVersion: 1, data: { ...data, originals: { 'entry_1': data.originals['daoyuan.regex.slot'] } } }],
    ['an extra field', { schemaVersion: 1, data: { ...data, note: 'x' } }],
  ])('rejects %s', (_name, envelope) => {
    expect(() => decodeCardOriginalsDocument(JSON.stringify(envelope))).toThrow();
  });

  it('addresses each document by its CardManifest hash under its schema version', () => {
    expect(cardOriginalsDocumentPathname(HASH)).toBe(`cards/originals/v1/${'ab'.repeat(32)}.json`);
    expect(() => cardOriginalsDocumentPathname('sha256:../../x' as typeof HASH)).toThrow();
  });
});

describe('immutable originals parts', () => {
  it('binds the requested part to its v1 path and rejects a different part or version', () => {
    const frozen = '{"data":{"cardManifestHash":"sha256:abababababababababababababababababababababababababababababababab","coreVersion":"5.6.0","originals":{"daoyuan.regex.slot":{"kind":"regex","reason":"unrepresentable","status":"unavailable"}},"part":"pool"},"schemaVersion":1}';
    expect(cardOriginalsPartPathname(HASH, 'pool')).toBe(`cards/original-parts/v1/${'ab'.repeat(32)}/pool.json`);
    const part = decodeCardOriginalsPart(frozen, 'pool');
    expect(encodeCardOriginalsPart(part, 'pool')).toBe(frozen);
    expect(() => decodeCardOriginalsPart(frozen, 'characters')).toThrow();
    expect(() => decodeCardOriginalsPart(frozen.replace('"schemaVersion":1', '"schemaVersion":2'), 'pool')).toThrow();
    expect(() => cardOriginalsPartPathname(HASH, '../pool')).toThrow();
  });
});
