import { createHash } from 'node:crypto';

import { authoringDraftSliceCodec } from '@daoyuan/domain/mod-content/draft-slices';
import type { AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from 'vitest';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import {
  AuthoringDraftSliceIntegrityError,
  decodeAuthoringDraftSliceFromStorage,
  encodeAuthoringDraftSliceForStorage,
  materializeAuthoringDraftFromStorage,
} from './draft-slice-storage';
import { encodeAuthoringDraftForStorage } from './draft-storage';

const baseDraft: AuthoringDraftData = {
  contentVersion: dymodTestContentVersion,
  version: '1.0.0',
  displayName: 'Snow',
  summary: 'before',
  tags: ['story'],
  dependencies: {},
  conflicts: {},
  entries: {},
  openingPresets: {},
  ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [], scriptOrder: [] },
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
    const persistedBase = structuredClone(base.envelope);
    const proposed = { ...baseDraft, summary: 'after' };
    const current = encodeAuthoringDraftForStorage(proposed);
    const slice = encodeAuthoringDraftSliceForStorage(basicAddress, {
      present: true,
      value: {
        version: proposed.version,
        displayName: proposed.displayName,
        summary: proposed.summary,
        tags: proposed.tags,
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
    expect(base.envelope).toEqual(persistedBase);
  });

  it('encodes an owning slice when content returns to base', () => {
    const edited = { ...baseDraft, summary: 'after' };
    const write = encodeAuthoringDraftSliceForStorage(basicAddress, {
      present: true,
      value: {
        version: edited.version,
        displayName: edited.displayName,
        summary: edited.summary,
        tags: edited.tags,
      },
    });
    const reverting = encodeAuthoringDraftSliceForStorage(basicAddress, {
      present: true,
      value: {
        version: baseDraft.version,
        displayName: baseDraft.displayName,
        summary: baseDraft.summary,
        tags: baseDraft.tags,
      },
    });

    expect(write.payloadBytes).toEqual(expect.any(Number));
    expect(reverting.envelope).toEqual({
      schemaVersion: 4,
      data: {
        present: true,
        value: {
          version: baseDraft.version,
          displayName: baseDraft.displayName,
          summary: baseDraft.summary,
          tags: baseDraft.tags,
        },
      },
    });
  });

  it('encodes one small style slice and its tombstone independently', () => {
    const address = { kind: 'style', itemKey: 'assets/first.css' } as const;
    const write = encodeAuthoringDraftSliceForStorage(address, {
      present: true,
      value: 'changed',
    });
    const tombstone = encodeAuthoringDraftSliceForStorage(address, { present: false });

    expect(write.payloadBytes).toBeLessThan(1_000);
    expect(tombstone.envelope.data).toEqual({ present: false });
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
        tags: proposed.tags,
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
      value: {
        version: '1.0.0',
        displayName: 'Snow',
        summary: 'after',
        tags: ['story'],
      },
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
        value: {
          version: '1.0.0',
          displayName: 'Snow',
          summary: 'after',
          tags: ['story'],
        },
      }),
      schemaVersion: 5,
    };
    expect(() => decodeAuthoringDraftSliceFromStorage(
      basicAddress,
      future,
      persistedIntegrity(future),
    )).toThrow();

    const historicalTombstone = JSON.parse('{"schemaVersion":1,"data":{"present":false}}') as unknown;
    expect(() => decodeAuthoringDraftSliceFromStorage(
      { kind: 'opening_presets', itemKey: '' },
      historicalTombstone,
      persistedIntegrity(historicalTombstone),
    )).toThrow(expect.objectContaining({ code: 'SLICE_VERSION_INVALID' }));
  });
});


describe('historical V1 slice materialization', () => {
  it('verifies the old materialized bytes and preserves presets after a new write', () => {
    const { contentVersion: ignoredTag, openingPresets: ignored, ordering, ...legacyData } = baseDraft;
    const { openingPresetOrder: ignoredOrder, scriptOrder: ignoredScripts, ...legacyOrdering } = ordering;
    void ignoredTag; void ignored; void ignoredOrder; void ignoredScripts;
    const base = { schemaVersion: 1, data: { ...legacyData, ordering: legacyOrdering } };
    const after = { schemaVersion: 1, data: { ...base.data, summary: 'historical update' } };
    const valueEnvelope = { schemaVersion: 1, data: { present: true, value: { version: baseDraft.version, displayName: baseDraft.displayName, summary: after.data.summary, tags: baseDraft.tags } } };
    const baseIdentity = persistedIntegrity(base);
    const afterIdentity = persistedIntegrity(after);
    const sliceIdentity = persistedIntegrity(valueEnvelope);
    const materialized = materializeAuthoringDraftFromStorage({ draftId: '01890d57-02d8-7cc1-98a1-123456789ab1', revision: 1, contentEnvelope: base, baseContentHash: baseIdentity.contentHash, basePayloadBytes: baseIdentity.payloadBytes, ...afterIdentity }, [{ draftRevision: 1, kind: 'basic', itemKey: '', valueEnvelope, valueHash: sliceIdentity.contentHash, valueBytes: sliceIdentity.payloadBytes }]);
    expect(materialized.envelope.schemaVersion).toBe(4);
    expect(materialized.data.summary).toBe('historical update');
    expect(materialized.data.openingPresets).toEqual({});
  });

  it('uses current aggregate bytes when a current slice updates a historical base', () => {
    const { contentVersion: ignoredTag, openingPresets: ignored, ordering, ...legacyData } = baseDraft;
    const { openingPresetOrder: ignoredOrder, scriptOrder: ignoredScripts, ...legacyOrdering } = ordering;
    void ignoredTag;
    void ignored;
    void ignoredOrder;
    void ignoredScripts;
    const base = { schemaVersion: 1, data: { ...legacyData, ordering: legacyOrdering } };
    const proposed = { ...baseDraft, summary: 'current update' };
    const current = encodeAuthoringDraftForStorage(proposed);
    const slice = encodeAuthoringDraftSliceForStorage(basicAddress, {
      present: true,
      value: {
        version: proposed.version,
        displayName: proposed.displayName,
        summary: proposed.summary,
        tags: proposed.tags,
      },
    });
    const baseIdentity = persistedIntegrity(base);
    const storage = {
      draftId: '01890d57-02d8-7cc1-98a1-123456789ab1',
      revision: 1,
      contentEnvelope: base,
      baseContentHash: baseIdentity.contentHash,
      basePayloadBytes: baseIdentity.payloadBytes,
      contentHash: current.contentHash,
      payloadBytes: current.payloadBytes,
    };
    const slices = [{
      draftRevision: 1,
      kind: 'basic' as const,
      itemKey: '',
      valueEnvelope: slice.envelope,
      valueHash: slice.contentHash,
      valueBytes: slice.payloadBytes,
    }];
    expect(materializeAuthoringDraftFromStorage(storage, slices).data).toEqual(proposed);

    const oldAggregateIdentity = persistedIntegrity({
      schemaVersion: 1,
      data: { ...base.data, summary: proposed.summary },
    });
    expect(() => materializeAuthoringDraftFromStorage({
      ...storage,
      ...oldAggregateIdentity,
    }, slices)).toThrow(expect.objectContaining({
      code: 'MATERIALIZED_CONTENT_HASH_MISMATCH',
    }));
  });
});
