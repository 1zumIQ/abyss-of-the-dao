import { createHash } from 'node:crypto';

import { authoringDraftSliceCodec } from '@daoyuan/domain/mod-content/draft-slices';
import type { AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from 'vitest';
import { createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import {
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

  // Both writers leave the EC2 base in place. The README slice has no entry-content tag.
  it.each([
    { writer: 2, contentHash: '3bdfa36030fa5967aa529717b93de17f675aacb80cd8c1dad9a74f4c46b437f2' },
    { writer: 3, contentHash: '363f5c69627b988e07bd998a45668af3c9b777c9d848fb4d37772bec6961e067' },
  ])('reads a v4 Draft whose README was saved by entry-content v$writer', ({ contentHash }) => {
    const base = { schemaVersion: 4, data: { ...baseDraft, contentVersion: 2 } };
    const valueEnvelope = { schemaVersion: 4, data: { present: true, value: 'edited README' } };
    const baseIdentity = persistedIntegrity(base);
    const sliceIdentity = persistedIntegrity(valueEnvelope);
    const materialized = materializeAuthoringDraftFromStorage({
      draftId: '01890d57-02d8-7cc1-98a1-123456789ab1',
      revision: 1,
      contentEnvelope: base,
      baseContentHash: baseIdentity.contentHash,
      basePayloadBytes: baseIdentity.payloadBytes,
      contentHash,
      payloadBytes: 343,
    }, [{
      draftRevision: 1,
      kind: 'readme',
      itemKey: '',
      valueEnvelope,
      valueHash: sliceIdentity.contentHash,
      valueBytes: sliceIdentity.payloadBytes,
    }]);

    expect(materialized.data).toMatchObject({ contentVersion: dymodTestContentVersion, readme: 'edited README' });
    expect(base.data.contentVersion).toBe(2);
  });

  it('encodes an owning slice when content returns to base', () => {
    const reverting = encodeAuthoringDraftSliceForStorage(basicAddress, {
      present: true,
      value: {
        version: baseDraft.version,
        displayName: baseDraft.displayName,
        summary: baseDraft.summary,
        tags: baseDraft.tags,
      },
    });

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

  it('rejects an aggregate hash older than the content version on its ordering slice', () => {
    const base = { schemaVersion: 4, data: { ...baseDraft, contentVersion: 2 } };
    const baseIdentity = persistedIntegrity(base);
    const { openingPresetOrder: _, ...ordering } = baseDraft.ordering;
    const valueEnvelope = { schemaVersion: 4, data: { present: true, value: { contentVersion: 3, ...ordering } } };
    const slice = persistedIntegrity(valueEnvelope);

    expect(() => materializeAuthoringDraftFromStorage({
      draftId: '01890d57-02d8-7cc1-98a1-123456789ab1',
      revision: 1,
      contentEnvelope: base,
      baseContentHash: baseIdentity.contentHash,
      basePayloadBytes: baseIdentity.payloadBytes,
      ...baseIdentity,
    }, [{
      draftRevision: 1,
      kind: 'ordering',
      itemKey: '',
      valueEnvelope,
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
    const row = {
      ...basicAddress,
      draftRevision: 1,
      valueEnvelope: encoded.envelope,
      valueHash: encoded.contentHash,
      valueBytes: encoded.payloadBytes,
    };
    expect(() => decodeAuthoringDraftSliceFromStorage({ ...row, valueBytes: row.valueBytes + 1 }, 1))
      .toThrow(expect.objectContaining({ code: 'SLICE_PAYLOAD_BYTES_MISMATCH' }));
    expect(() => decodeAuthoringDraftSliceFromStorage({ ...row, valueHash: '0'.repeat(64) }, 1))
      .toThrow(expect.objectContaining({ code: 'SLICE_CONTENT_HASH_MISMATCH' }));
    expect(() => decodeAuthoringDraftSliceFromStorage(row, 1, { kind: 'relations', itemKey: '' }))
      .toThrow(expect.objectContaining({ code: 'SLICE_ADDRESS_MISMATCH' }));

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
    const historical = (kind: 'basic' | 'opening_presets', valueEnvelope: unknown) => {
      const { contentHash, payloadBytes } = persistedIntegrity(valueEnvelope);
      return { ...row, kind, valueEnvelope, valueHash: contentHash, valueBytes: payloadBytes };
    };
    expect(() => decodeAuthoringDraftSliceFromStorage(historical('basic', future), 1)).toThrow();

    const historicalTombstone = JSON.parse('{"schemaVersion":1,"data":{"present":false}}') as unknown;
    expect(() => decodeAuthoringDraftSliceFromStorage(historical('opening_presets', historicalTombstone), 1))
      .toThrow(expect.objectContaining({ code: 'SLICE_VERSION_INVALID' }));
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


/**
 * Drafts saved before entries stated their operation: an entry-content 3
 * base, an entry slice tagged 3 and the aggregate that writer recorded, whose
 * entries carry no `operation`.
 */
describe('Draft aggregates recorded before entry operations', () => {
  const entryId = 'entry_019ac375-2a81-7c02-9019-7ed13a459251';
  const preChangeEntry = {
    type: 'worldbook',
    content: { displayName: 'Snow', worldbook: createDymodTestWorldbook(), images: [] },
  } as const;
  const { contentVersion: ignoredTag, ...currentFields } = baseDraft;
  void ignoredTag;
  const preChangeBase = {
    schemaVersion: 4,
    data: {
      ...currentFields,
      contentVersion: 3,
      entries: { [entryId]: preChangeEntry },
      ordering: { ...baseDraft.ordering, worldbookOrder: [entryId] },
    },
  };

  function storageWith(slices: readonly { address: { kind: 'entry' | 'readme'; itemKey: string }; valueEnvelope: unknown }[], aggregate: unknown) {
    const baseIdentity = persistedIntegrity(preChangeBase);
    return [{
      draftId: '01890d57-02d8-7cc1-98a1-123456789ab1',
      revision: 2,
      contentEnvelope: preChangeBase,
      baseContentHash: baseIdentity.contentHash,
      basePayloadBytes: baseIdentity.payloadBytes,
      ...persistedIntegrity(aggregate),
    }, slices.map(({ address, valueEnvelope }) => {
      const identity = persistedIntegrity(valueEnvelope);
      return {
        draftRevision: 1,
        kind: address.kind,
        itemKey: address.itemKey,
        valueEnvelope,
        valueHash: identity.contentHash,
        valueBytes: identity.payloadBytes,
      };
    })] as const;
  }

  it('matches the recorded hash of a Draft whose entry slice was written before operations', () => {
    const editedEntry = { ...preChangeEntry, content: { ...preChangeEntry.content, displayName: 'Snowfall' } };
    const aggregate = {
      schemaVersion: 4,
      data: { ...preChangeBase.data, entries: { [entryId]: editedEntry } },
    };
    const [row, slices] = storageWith([{
      address: { kind: 'entry', itemKey: entryId },
      valueEnvelope: { schemaVersion: 4, data: { present: true, value: { contentVersion: 3, ...editedEntry } } },
    }], aggregate);

    const materialized = materializeAuthoringDraftFromStorage(row, slices);

    expect(materialized.data.contentVersion).toBe(5);
    expect(materialized.data.entries[entryId]).toEqual({ ...editedEntry, operation: 'add' });
  });

  it('matches the recorded hash of a pre-change Draft whose untagged section was edited', () => {
    const aggregate = { schemaVersion: 4, data: { ...preChangeBase.data, readme: 'edited README' } };
    const [row, slices] = storageWith([{
      address: { kind: 'readme', itemKey: '' },
      valueEnvelope: { schemaVersion: 4, data: { present: true, value: 'edited README' } },
    }], aggregate);

    expect(materializeAuthoringDraftFromStorage(row, slices).data).toMatchObject({
      readme: 'edited README',
      entries: { [entryId]: { operation: 'add' } },
    });
  });

  it('still rejects an aggregate that does not describe the materialized entries', () => {
    const aggregate = { schemaVersion: 4, data: { ...preChangeBase.data, readme: 'edited README', entries: {} } };
    const [row, slices] = storageWith([{
      address: { kind: 'readme', itemKey: '' },
      valueEnvelope: { schemaVersion: 4, data: { present: true, value: 'edited README' } },
    }], aggregate);

    expect(() => materializeAuthoringDraftFromStorage(row, slices)).toThrow(expect.objectContaining({
      code: 'MATERIALIZED_CONTENT_HASH_MISMATCH',
    }));
  });
});
