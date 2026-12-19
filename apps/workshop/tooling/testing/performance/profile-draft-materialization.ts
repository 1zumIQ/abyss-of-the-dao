import { strict as assert } from 'node:assert';

import { createBlankAuthoringDraft } from '@daoyuan/editor/domain/blank-draft';
import { createDraftEntry } from '@daoyuan/editor/domain/entry-mutations';
import {
  applyAuthoringDraftSlice,
  applyAuthoringDraftSlices,
  authoringDraftSliceData,
  readAuthoringDraftSlice,
  type AuthoringDraftSliceAddressV2,
} from '@daoyuan/domain/mod-content/draft-slices';
import { materializeAuthoringDraftFromStorage, encodeAuthoringDraftSliceForStorage } from '@daoyuan/editor/drafts/draft-slice-storage';
import { encodeValidatedAuthoringDraftForStorage } from '@daoyuan/editor/drafts/draft-storage';

// Synthetic local data only. Run separately from builds/tests; timings are not
// production SLOs. Keep the sequential single-slice API as the old algorithm's
// comparison, so both paths use exactly the same decoded input and output.
const count = 4096;
const base = createBlankAuthoringDraft('Materialization profile');
const id = (index: number) => `entry_01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`;
const template = createDraftEntry(base, { type: 'worldbook', label: 'Entry' }, {
  entryId: () => id(1), regexId: () => '00000000-0000-4000-8000-000000000001',
}).draft.entries[id(1)];
if (!template || template.type !== 'worldbook' || template.operation === 'replace') throw new Error('Expected a Worldbook fixture');
const slices = Array.from({ length: count }, (_, index) => ({
  kind: 'entry' as const, itemKey: id(index + 1), present: true as const, contentVersion: base.contentVersion,
  value: {
    ...template,
    content: { ...template.content, worldbook: { ...template.content.worldbook, id: index } },
  },
}));
const sequential = () => slices.reduce(applyAuthoringDraftSlice, base);
const bulk = () => applyAuthoringDraftSlices(base, slices);
assert.deepEqual(bulk(), sequential());
assert.deepEqual(base.entries, {});

function profile(phase: string, action: () => unknown, sampleCount = 5) {
  action();
  const samples = Array.from({ length: sampleCount }, () => {
    const start = performance.now();
    action();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  console.log(JSON.stringify({
    phase, entryCount: count, sampleCount,
    wallP50Ms: Number(samples[Math.floor(samples.length / 2)]!.toFixed(3)),
    wallMaxMs: Number(samples.at(-1)!.toFixed(3)),
  }));
}
profile('sequential-single-slice-api', sequential, 3);
profile('bulk-slice-overlay', bulk);

const finalDraft = { ...bulk(), ordering: { ...base.ordering, worldbookOrder: slices.map((slice) => slice.itemKey) } };
const encodedBase = encodeValidatedAuthoringDraftForStorage(base);
const encodedFinal = encodeValidatedAuthoringDraftForStorage(finalDraft);
const addressed: Array<{ address: AuthoringDraftSliceAddressV2; data: ReturnType<typeof authoringDraftSliceData> }> = [
  ...slices.map((slice) => ({ address: { kind: slice.kind, itemKey: slice.itemKey }, data: authoringDraftSliceData(slice) })),
  {
    address: { kind: 'ordering' as const, itemKey: '' },
    data: readAuthoringDraftSlice(finalDraft, { kind: 'ordering', itemKey: '' }),
  },
];
const persisted = addressed.map(({ address, data }) => {
  const encoded = encodeAuthoringDraftSliceForStorage(address, data);
  return {
    draftRevision: 1, ...address,
    valueEnvelope: encoded.envelope, valueHash: encoded.contentHash, valueBytes: encoded.payloadBytes,
  };
});
const row = {
  draftId: '01890d57-02d8-7cc1-98a1-123456789abc', revision: 1,
  contentEnvelope: encodedBase.envelope, contentHash: encodedFinal.contentHash, payloadBytes: encodedFinal.payloadBytes,
  baseContentHash: encodedBase.contentHash, basePayloadBytes: encodedBase.payloadBytes,
};
assert.deepEqual(materializeAuthoringDraftFromStorage(row, persisted).data, finalDraft);
profile('verified-storage-materialization', () => materializeAuthoringDraftFromStorage(row, persisted));
