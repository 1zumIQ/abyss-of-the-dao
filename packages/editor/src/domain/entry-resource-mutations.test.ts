import { describe, expect, it } from 'vitest';

import { authoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import type { WorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';

import { createBlankAuthoringDraft } from './blank-draft';
import { createDraftEntry, updateDraftEntryMetadata } from './entry-mutations';
import { attachCreatedResourceEntries, attachCreatedResourceEntry, replaceResourceEntrySource } from './entry-resource-mutations';
import { type DraftEntryIdentityFactory } from '@daoyuan/editor/domain/kinds';

const worldbookEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a00';
const existingRegexEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a01';
const existingRegexId = '123e4567-e89b-42d3-a456-426614174000';
const source = {
  kind: 'draft_private',
  privateObjectId: '01890d57-02d8-7cc1-98a1-123456789aff',
  blobId: `sha256:${'b'.repeat(64)}`,
  byteLength: 64,
} as const;

const entryId = (index: number) => `entry_01890d57-02d8-7cc1-98a1-${(0x1000 + index).toString(16).padStart(12, '0')}`;
const regexId = (index: number) => `123e4567-e89b-42d3-a456-${(0x2000 + index).toString(16).padStart(12, '0')}`;

/** Hands out the listed identities in order and records which were taken. */
function identities(entryIds: readonly string[], regexIds: readonly string[]) {
  const taken: string[] = [];
  const factory: DraftEntryIdentityFactory = {
    entryId: () => {
      const id = entryIds[taken.filter((value) => value.startsWith('entry_')).length]!;
      taken.push(id);
      return id;
    },
    regexId: () => {
      const id = regexIds[taken.filter((value) => !value.startsWith('entry_')).length]!;
      taken.push(id);
      return id;
    },
  };
  return { factory, taken };
}

function currentDraft(): ReadonlyAuthoringDraftData {
  const worldbook = createDraftEntry(
    createBlankAuthoringDraft('Snow'),
    { type: 'worldbook', label: 'Lore' },
    identities([worldbookEntryId], []).factory,
  );
  return attachCreatedResourceEntry(worldbook.draft, {
    type: 'regex',
    metadata: { name: 'Existing', enabled: true, localId: existingRegexId },
    source,
  }, identities([existingRegexEntryId], []).factory).draft;
}

it('rejects native file and metadata changes on a patch reference', () => {
  const draft = createBlankAuthoringDraft('Snow');
  draft.entries[existingRegexEntryId] = {
    type: 'regex', operation: 'replace', source,
    target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.snow' },
  };
  expect(() => replaceResourceEntrySource(draft, existingRegexEntryId, { type: 'regex', source }))
    .toThrow(expect.objectContaining({ code: 'ENTRY_IDENTITY_CHANGED' }));
  expect(() => updateDraftEntryMetadata(draft, existingRegexEntryId, { name: 'Renamed' }))
    .toThrow(expect.objectContaining({ code: 'ENTRY_CONVERSION_INVALID' }));
});

type Input = Parameters<typeof attachCreatedResourceEntries>[1][number];

function input(type: WorkshopEntryResourceKind, localId: string | null, name: string = type): Input {
  return { type, metadata: { name, enabled: true, localId }, source };
}

/** The oracle: one attach call per input, threading the Draft through. */
function attachSequentially(
  current: ReadonlyAuthoringDraftData,
  inputs: readonly Input[],
  factory: DraftEntryIdentityFactory,
) {
  let draft = current;
  const entryIds = inputs.map((item) => {
    const created = attachCreatedResourceEntry(draft, item, factory);
    draft = created.draft;
    return created.entryId;
  });
  return { draft, entryIds };
}

/** Deterministic PRNG so a failing case reproduces from its seed. */
function mulberry32(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

describe('attachCreatedResourceEntries', () => {
  it.each([
    ['mixed Regex and script', [input('regex', null), input('script', null), input('regex', null), input('script', null)]],
    ['script only', [input('script', null), input('script', null)]],
    ['an imported ID taken earlier in the batch', [input('regex', regexId(90)), input('regex', regexId(90))]],
    ['an imported ID the Draft already uses', [input('regex', existingRegexId), input('regex', regexId(91))]],
    ['an invalid imported ID', [input('regex', 'not-a-uuid'), input('script', null)]],
    ['no inputs', []],
  ])('matches consecutive single attaches for %s', (_name, inputs) => {
    const current = currentDraft();
    const entryIds = inputs.map((_item, index) => entryId(index));
    const regexIds = inputs.map((_item, index) => regexId(index));
    const batch = identities(entryIds, regexIds);
    const sequential = identities(entryIds, regexIds);

    const batched = attachCreatedResourceEntries(current, inputs, batch.factory);
    const expected = attachSequentially(current, inputs, sequential.factory);

    expect(batched.draft).toEqual(expected.draft);
    expect(batched.entryIds).toEqual(expected.entryIds);
    expect(batch.taken).toEqual(sequential.taken);
    expect(authoringDraftDataSchema.safeParse(batched.draft).success).toBe(true);
  });

  it('matches consecutive single attaches on random batches', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const random = mulberry32(seed);
      const pool = [existingRegexId, regexId(50), regexId(51), 'not-a-uuid'];
      const inputs = Array.from({ length: Math.floor(random() * 8) }, () => input(
        random() < 0.6 ? 'regex' : 'script',
        random() < 0.4 ? null : pool[Math.floor(random() * pool.length)]!,
      ));
      const entryIds = inputs.map((_item, index) => entryId(index));
      const regexIds = inputs.map((_item, index) => regexId(index));
      const batch = identities(entryIds, regexIds);
      const sequential = identities(entryIds, regexIds);

      const batched = attachCreatedResourceEntries(currentDraft(), inputs, batch.factory);
      const expected = attachSequentially(currentDraft(), inputs, sequential.factory);

      expect({ seed, draft: batched.draft, taken: batch.taken })
        .toEqual({ seed, draft: expected.draft, taken: sequential.taken });
    }
  });

  it('keeps an imported Regex ID and appends to each ordering in input order', () => {
    const result = attachCreatedResourceEntries(currentDraft(), [
      input('script', null, 'First script'),
      input('regex', regexId(70), 'Kept'),
      input('script', null, 'Second script'),
    ], identities([entryId(0), entryId(1), entryId(2)], []).factory);

    expect(result.entryIds).toEqual([entryId(0), entryId(1), entryId(2)]);
    expect(result.draft.entries[entryId(1)]).toMatchObject({ type: 'regex', localId: regexId(70), name: 'Kept' });
    expect(result.draft.ordering.regexOrder).toEqual([existingRegexEntryId, entryId(1)]);
    expect(result.draft.ordering.scriptOrder).toEqual([entryId(0), entryId(2)]);
  });

  it.each([
    ['an entry ID the Draft holds', [entryId(0), existingRegexEntryId], [regexId(0), regexId(1)]],
    ['an entry ID earlier in the batch', [entryId(0), entryId(0)], [regexId(0), regexId(1)]],
    ['a generated Regex ID the Draft holds', [entryId(0), entryId(1)], [regexId(0), existingRegexId]],
    ['a generated Regex ID earlier in the batch', [entryId(0), entryId(1)], [regexId(0), regexId(0)]],
  ])('rejects %s without changing the Draft', (_name, entryIds, regexIds) => {
    const current = currentDraft();
    const before = structuredClone(current);

    expect(() => attachCreatedResourceEntries(
      current,
      [input('regex', null), input('regex', null)],
      identities(entryIds, regexIds).factory,
    )).toThrow(expect.objectContaining({ code: 'ENTRY_IDENTITY_CHANGED' }));
    expect(current).toEqual(before);
  });
});
