import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isWorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import { WORKSHOP_ENTRY_ORDERING_KEYS, workshopEntryOrderingKey } from '@daoyuan/domain/entry-content/facts';
import { type DraftEntryIdentityFactory } from '@daoyuan/editor/domain/kinds';
import { workshopDymodEntityDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';
import { authoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';

import { createBlankAuthoringDraft } from './blank-draft';
import { attachCreatedResourceEntry } from './entry-resource-mutations';
import {
  createDraftEntry,
  deleteDraftEntries,
  disableDraftEntryRecursion,
  reorderDraftEntries,
  withDerivedEntryFields,
} from './entry-mutations';

type Draft = ReturnType<typeof createBlankAuthoringDraft>;
type Kind = 'worldbook' | 'character' | 'regex' | 'script';

function identities(index: number): DraftEntryIdentityFactory {
  const suffix = index.toString(16).padStart(12, '0');
  return {
    entryId: () => `entry_01890d57-02d8-7cc1-98a1-${suffix}`,
    regexId: () => `01890d57-02d8-4cc1-98a1-${suffix}`,
  };
}

function created(current: Draft, type: Kind, index: number): Draft {
  const factory = identities(index);
  if (!isWorkshopEntryResourceKind(type)) return createDraftEntry(current, { type, label: `条目 ${index}` }, factory).draft as Draft;
  return attachCreatedResourceEntry(current, {
    type,
    metadata: { name: `条目 ${index}`, enabled: true, localId: null },
    source: {
      kind: 'draft_private',
      privateObjectId: '01890d57-02d8-7cc1-98a1-123456789aff',
      blobId: `sha256:${'b'.repeat(64)}`,
      byteLength: 64,
    },
  }, factory).draft as Draft;
}

/** Each ordering lists exactly the entries of its own kinds, once each. */
function expectOrderingsClosed(draft: Draft): void {
  for (const key of WORKSHOP_ENTRY_ORDERING_KEYS) {
    const expected = Object.entries(draft.entries)
      .filter(([, entry]) => workshopEntryOrderingKey(entry.type) === key)
      .map(([entryId]) => entryId);
    expect([...draft.ordering[key]].sort()).toEqual(expected.sort());
  }
}

const operationArb = fc.oneof(
  fc.record({ op: fc.constant('create' as const), type: fc.constantFrom<Kind>('worldbook', 'character', 'regex', 'script') }),
  fc.record({ op: fc.constant('delete' as const), picks: fc.array(fc.nat(), { maxLength: 3 }) }),
  fc.record({ op: fc.constant('reorder' as const), keys: fc.array(fc.nat(), { minLength: 8, maxLength: 8 }) }),
  fc.record({ op: fc.constant('disable-recursion' as const) }),
);

describe('Draft entry orderings', () => {
  it('keep every ordering an exact permutation of its kinds through any sequence of entry mutations', () => {
    fc.assert(
      fc.property(fc.array(operationArb, { maxLength: 14 }), (operations) => {
        let draft = createBlankAuthoringDraft('Snow') as Draft;
        operations.forEach((operation, index) => {
          if (operation.op === 'create') {
            draft = created(draft, operation.type, index);
          } else if (operation.op === 'delete') {
            const ids = Object.keys(draft.entries);
            const picked = [...new Set(operation.picks.filter(() => ids.length > 0).map((pick) => ids[pick % ids.length]!))];
            const next = deleteDraftEntries(draft, picked) as Draft;
            for (const id of ids) expect(id in next.entries).toBe(!picked.includes(id));
            draft = next;
          } else if (operation.op === 'reorder') {
            const requested = Object.fromEntries(WORKSHOP_ENTRY_ORDERING_KEYS.map((key) => [
              key,
              draft.ordering[key]
                .map((id, position) => ({ id, rank: operation.keys[position % 8]! + position / 100 }))
                .sort((left, right) => left.rank - right.rank)
                .map(({ id }) => id),
            ]));
            draft = reorderDraftEntries(draft, requested) as Draft;
            for (const key of WORKSHOP_ENTRY_ORDERING_KEYS) expect(draft.ordering[key]).toEqual(requested[key]);
          } else {
            draft = disableDraftEntryRecursion(draft).draft as Draft;
            // Disabling twice changes nothing more.
            const again = disableDraftEntryRecursion(draft);
            expect(again.affectedEntryIds).toEqual([]);
            expect(again.draft).toBe(draft);
          }
          expectOrderingsClosed(draft);
        });

        // Any ordering that drops, repeats or borrows an entry is refused.
        for (const key of WORKSHOP_ENTRY_ORDERING_KEYS) {
          const order = draft.ordering[key];
          if (order.length === 0) continue;
          for (const broken of [order.slice(1), [...order, order[0]!]]) {
            expect(() => reorderDraftEntries(draft, { [key]: broken }))
              .toThrow(expect.objectContaining({ code: 'ENTRY_ORDER_INVALID' }));
          }
        }
      }),
      { numRuns: 100, seed: 20261243 },
    );
  });
});

const characterNameArb = fc.constantFrom('雪', ' 雪 ', '楚瑶', 'Snow', '', '  ', '雪·晴');
const keywordArb = fc.constantFrom('雪', '楚瑶', 'Snow', 'winter', ' 雪', '');

describe('Character name keyword defaulting', () => {
  it('keeps every authored keyword through any sequence of renames and adds each trimmed current name', () => {
    fc.assert(
      fc.property(
        fc.array(keywordArb, { maxLength: 4 }),
        fc.array(characterNameArb, { minLength: 1, maxLength: 5 }),
        (authoredKeys, names) => {
          const draft = created(createBlankAuthoringDraft('Snow') as Draft, 'character', 1);
          const base = Object.values(draft.entries)[0]!;
          if (base.type !== 'character' || base.operation !== 'add') throw new Error('expected a character addition');
          let entry = { ...base, content: { ...base.content, worldbook: { ...base.content.worldbook, keys: authoredKeys } } };
          const seen = new Set<string>(authoredKeys);
          for (const name of names) {
            entry = withDerivedEntryFields({ ...entry, content: { ...entry.content, displayName: name } });
            if (name.trim()) seen.add(name.trim());
            const keys = entry.content.worldbook.keys;
            // A rename never drops an earlier name or an authored keyword, and lists each keyword once.
            expect(new Set(keys)).toEqual(seen);
            expect(new Set(keys).size).toBe(keys.length);
            expect(withDerivedEntryFields(entry)).toBe(entry);
          }
        },
      ),
      { numRuns: 200, seed: 20261213 },
    );
  });
});

// Labels around the entity name capacity, with astral code points, padding and composable marks.
const labelArb = fc.tuple(
  fc.constantFrom('', ' ', '雪', 'e\u0301', '😀'),
  fc.constantFrom(0, IMAGE_NAME_MAX_LENGTH - 2, IMAGE_NAME_MAX_LENGTH - 1, IMAGE_NAME_MAX_LENGTH, IMAGE_NAME_MAX_LENGTH + 1),
  fc.constantFrom('名', 'a', '😀'),
  fc.constantFrom('', ' ', '·', '\u0301'),
).map(([head, fill, filler, tail]) => `${head}${filler.repeat(Math.ceil(fill / filler.length))}${tail}`);

describe('Draft entry creation', () => {
  it('turns every label the create command admits into a Draft the Draft schema accepts', () => {
    fc.assert(
      fc.property(fc.constantFrom('worldbook' as const, 'character' as const), labelArb, (type, label) => {
        fc.pre(workshopDymodEntityDisplayNameSchemaV1.safeParse(label).success);
        const { draft } = createDraftEntry(createBlankAuthoringDraft('Snow'), { type, label }, identities(1));
        expect(authoringDraftDataSchema.safeParse(draft).success).toBe(true);
      }),
      { numRuns: 200, seed: 20261220 },
    );
  });
});
