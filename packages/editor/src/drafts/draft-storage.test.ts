import { describe, expect, it } from 'vitest';

import {
  AuthoringDraftIntegrityError,
  decodeAuthoringDraftFromStorage,
  encodeAuthoringDraftForStorage,
} from './draft-storage';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { createHash } from 'node:crypto';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

const draft = {
  version: '',
  displayName: 'Snow',
  summary: '',
  tags: ['story'],
  dependencies: { 'daoyuan.core': '^5.2.0' },
  conflicts: {},
  contentVersion: dymodTestContentVersion,
  entries: {},
  openingPresets: {},
  ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [], scriptOrder: [] },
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
      ordering: { scriptOrder: [], styleOrder: [], regexOrder: [], worldbookOrder: [], openingPresetOrder: [] },
      entries: {},
      contentVersion: dymodTestContentVersion,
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
      schemaVersion: 4,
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

  it('reads verified v2 bytes as a scriptless v3 Draft and never admits scripts into v2', () => {
    const v2Bytes = '{"data":{"assets":{},"conflicts":{},"dependencies":{"daoyuan.core":"^5.2.0"},"displayName":"Snow","entries":{},"openingPresets":{},"ordering":{"openingPresetOrder":[],"regexOrder":[],"styleOrder":[],"worldbookOrder":[]},"readme":null,"styles":{},"summary":"","tags":["story"],"version":""},"schemaVersion":2}';
    const v2Envelope: unknown = JSON.parse(v2Bytes);
    const decoded = decodeAuthoringDraftFromStorage(v2Envelope, persistedIntegrity(v2Envelope));
    expect(decoded.persistedSchemaVersion).toBe(2);
    expect(decoded.data).toEqual(draft);

    const scriptInV2 = { schemaVersion: 2, data: draft };
    expect(() => decodeAuthoringDraftFromStorage(scriptInV2, persistedIntegrity(scriptInV2))).toThrow();
  });

  it('fails closed on unknown future versions after wire verification', () => {
    const futureEnvelope = { schemaVersion: 5, data: draft };

    expect(() => decodeAuthoringDraftFromStorage(
      futureEnvelope,
      persistedIntegrity(futureEnvelope),
    )).toThrow();
  });
});
