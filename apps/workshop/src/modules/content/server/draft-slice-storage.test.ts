import { createHash } from 'node:crypto';

import {
  authoringDraftSliceCodec,
  type AuthoringDraftDataV1,
} from '@/modules/content/domain';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from 'vitest';

import {
  AuthoringDraftSliceIntegrityError,
  decodeAuthoringDraftSliceFromStorage,
  encodeAuthoringDraftSliceForStorage,
  materializeAuthoringDraftFromStorage,
  planAuthoringDraftSliceWrites,
} from './draft-slice-storage';
import { encodeAuthoringDraftForStorage } from './draft-storage';

const baseDraft: AuthoringDraftDataV1 = {
  version: '1.0.0',
  displayName: 'Snow',
  summary: 'before',
  dependencies: {},
  conflicts: {},
  entries: {},
  ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [] },
  readme: 'large immutable base',
  styles: {},
  assets: {},
};

const basicAddress = { kind: 'basic', itemKey: '' } as const;

function persistedIntegrity(value: unknown) {
  const canonicalJson = requireCanonicalJson(value);
  return {
    contentHash: createHash('sha256').update(canonicalJson, 'utf8').digest('hex'),
    payloadBytes: Buffer.byteLength(canonicalJson, 'utf8'),
  };
}

describe('authoring Draft slice storage', () => {
  it('materializes a verified current Draft without rewriting its base envelope', () => {
    const base = encodeAuthoringDraftForStorage(baseDraft);
    const proposed = { ...baseDraft, summary: 'after' };
    const current = encodeAuthoringDraftForStorage(proposed);
    const slice = encodeAuthoringDraftSliceForStorage(basicAddress, {
      present: true,
      value: {
        version: proposed.version,
        displayName: proposed.displayName,
        summary: proposed.summary,
      },
    });

    const materialized = materializeAuthoringDraftFromStorage({
      draftId: '01890d57-02d8-7cc1-98a1-123456789ab1',
      revision: 1,
      contentEnvelope: base.envelope,
      baseContentHash: base.contentHash,
      basePayloadBytes: base.payloadBytes,
      contentHash: current.contentHash,
      payloadBytes: current.payloadBytes,
    }, [{
      draftRevision: 1,
      kind: 'basic',
      itemKey: '',
      valueEnvelope: slice.envelope,
      valueHash: slice.contentHash,
      valueBytes: slice.payloadBytes,
    }]);

    expect(materialized.data).toEqual(proposed);
    expect(materialized.baseData).toEqual(baseDraft);
  });

  it('plans one owning slice and records the current revision when content returns to base', () => {
    const edited = { ...baseDraft, summary: 'after' };
    const writes = planAuthoringDraftSliceWrites(baseDraft, baseDraft, edited);
    const reverting = planAuthoringDraftSliceWrites(baseDraft, edited, baseDraft);

    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      address: basicAddress,
      encoded: { payloadBytes: expect.any(Number) },
    });
    expect(reverting).toMatchObject([{
      address: basicAddress,
      encoded: {
        envelope: {
          schemaVersion: 1,
          data: {
            present: true,
            value: {
              version: baseDraft.version,
              displayName: baseDraft.displayName,
              summary: baseDraft.summary,
            },
          },
        },
      },
    }]);
  });

  it('isolates a style edit from its large sibling and materializes a tombstone', () => {
    const styleBase = {
      ...baseDraft,
      styles: {
        'assets/first.css': 'a'.repeat(128_000),
        'assets/second.css': 'b'.repeat(128_000),
      },
      ordering: {
        ...baseDraft.ordering,
        styleOrder: ['assets/first.css', 'assets/second.css'],
      },
    };
    const edited = {
      ...styleBase,
      styles: { ...styleBase.styles, 'assets/first.css': 'changed' },
    };
    const writes = planAuthoringDraftSliceWrites(styleBase, styleBase, edited);

    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      address: { kind: 'style', itemKey: 'assets/first.css' },
    });
    expect(writes[0]?.encoded?.payloadBytes).toBeLessThan(1_000);

    const deleted = {
      ...edited,
      styles: { 'assets/second.css': styleBase.styles['assets/second.css']! },
      ordering: {
        ...styleBase.ordering,
        styleOrder: ['assets/second.css'],
      },
    };
    const deletionWrites = planAuthoringDraftSliceWrites(styleBase, edited, deleted);
    const tombstone = deletionWrites.find(
      ({ address }) => (
        address.kind === 'style'
        && address.itemKey === 'assets/first.css'
      ),
    );
    expect(tombstone?.encoded?.envelope.data).toEqual({ present: false });
  });

  it('rejects a materialized Draft whose authoritative full hash is stale', () => {
    const base = encodeAuthoringDraftForStorage(baseDraft);
    const proposed = { ...baseDraft, summary: 'after' };
    const current = encodeAuthoringDraftForStorage(proposed);
    const slice = encodeAuthoringDraftSliceForStorage(basicAddress, {
      present: true,
      value: {
        version: proposed.version,
        displayName: proposed.displayName,
        summary: proposed.summary,
      },
    });

    expect(() => materializeAuthoringDraftFromStorage({
      draftId: '01890d57-02d8-7cc1-98a1-123456789ab1',
      revision: 1,
      contentEnvelope: base.envelope,
      baseContentHash: base.contentHash,
      basePayloadBytes: base.payloadBytes,
      contentHash: '0'.repeat(64),
      payloadBytes: current.payloadBytes,
    }, [{
      draftRevision: 1,
      kind: 'basic',
      itemKey: '',
      valueEnvelope: slice.envelope,
      valueHash: slice.contentHash,
      valueBytes: slice.payloadBytes,
    }])).toThrow(expect.objectContaining({
      code: 'MATERIALIZED_CONTENT_HASH_MISMATCH',
    }));
  });

  it('verifies slice bytes before decoding and rejects unknown future versions', () => {
    const encoded = encodeAuthoringDraftSliceForStorage(basicAddress, {
      present: true,
      value: { version: '1.0.0', displayName: 'Snow', summary: 'after' },
    });
    expect(() => decodeAuthoringDraftSliceFromStorage(
      basicAddress,
      encoded.envelope,
      { ...encoded, payloadBytes: encoded.payloadBytes + 1 },
    )).toThrow(expect.objectContaining({ code: 'SLICE_PAYLOAD_BYTES_MISMATCH' }));
    expect(() => decodeAuthoringDraftSliceFromStorage(
      basicAddress,
      encoded.envelope,
      { ...encoded, contentHash: '0'.repeat(64) },
    )).toThrow(AuthoringDraftSliceIntegrityError);

    const future = {
      ...authoringDraftSliceCodec.encode({
        present: true,
        value: { version: '1.0.0', displayName: 'Snow', summary: 'after' },
      }),
      schemaVersion: 2,
    };
    expect(() => decodeAuthoringDraftSliceFromStorage(
      basicAddress,
      future,
      persistedIntegrity(future),
    )).toThrow();
  });
});
