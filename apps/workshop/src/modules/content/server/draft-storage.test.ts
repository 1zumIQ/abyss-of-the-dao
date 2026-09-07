import { describe, expect, it } from 'vitest';

import {
  AuthoringDraftIntegrityError,
  decodeAuthoringDraftFromStorage,
  encodeAuthoringDraftForStorage,
} from './draft-storage';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { createHash } from 'node:crypto';

const draft = {
  version: '',
  displayName: 'Snow',
  summary: '',
  tags: ['story'],
  dependencies: { 'daoyuan.core': '^5.2.0' },
  conflicts: {},
  entries: {},
  openingPresets: {},
  ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [] },
  readme: null,
  styles: {},
  assets: {},
};

function persistedIntegrity(value: unknown) {
  const canonicalJson = requireCanonicalJson(value);
  return {
    contentHash: createHash('sha256').update(canonicalJson, 'utf8').digest('hex'),
    payloadBytes: Buffer.byteLength(canonicalJson, 'utf8'),
  };
}

describe('authoring draft storage encoding', () => {
  it('is deterministic across object insertion order', () => {
    const first = encodeAuthoringDraftForStorage(draft);
    const second = encodeAuthoringDraftForStorage({
      assets: {},
      styles: {},
      readme: null,
      ordering: { styleOrder: [], regexOrder: [], worldbookOrder: [], openingPresetOrder: [] },
      entries: {},
      openingPresets: {},
      conflicts: {},
      dependencies: { 'daoyuan.core': '^5.2.0' },
      summary: '',
      tags: ['story'],
      displayName: 'Snow',
      version: '',
    });

    expect(second.canonicalJson).toBe(first.canonicalJson);
    expect(second.contentHash).toBe(first.contentHash);
    expect(second.payloadBytes).toBe(Buffer.byteLength(first.canonicalJson, 'utf8'));
  });

  it('encodes only the current versioned envelope', () => {
    const encoded = encodeAuthoringDraftForStorage(draft);
    expect(encoded.envelope).toEqual({
      schemaVersion: 2,
      data: draft,
    });
    expect(decodeAuthoringDraftFromStorage(encoded.envelope, encoded).data).toEqual(draft);
  });

  it('verifies the historical wire identity before stripping same-version additions', () => {
    const encoded = encodeAuthoringDraftForStorage(draft);
    const extendedEnvelope = {
      ...encoded.envelope,
      wireExtension: true,
      data: { ...encoded.envelope.data, dataExtension: true },
    };
    const extendedIntegrity = persistedIntegrity(extendedEnvelope);

    expect(decodeAuthoringDraftFromStorage(
      extendedEnvelope,
      extendedIntegrity,
    ).data).toEqual(draft);
    expect(() => decodeAuthoringDraftFromStorage(extendedEnvelope, encoded))
      .toThrow(expect.objectContaining({ code: 'CONTENT_HASH_MISMATCH' }));
    expect(() => decodeAuthoringDraftFromStorage(encoded.envelope, {
      contentHash: encoded.contentHash,
      payloadBytes: encoded.payloadBytes + 1,
    })).toThrow(expect.objectContaining({ code: 'PAYLOAD_BYTES_MISMATCH' }));
    expect(() => decodeAuthoringDraftFromStorage(extendedEnvelope, encoded))
      .toThrow(AuthoringDraftIntegrityError);
  });

  it('fails closed on unknown future versions after wire verification', () => {
    const futureEnvelope = { schemaVersion: 3, data: draft };

    expect(() => decodeAuthoringDraftFromStorage(
      futureEnvelope,
      persistedIntegrity(futureEnvelope),
    )).toThrow();
  });
});
