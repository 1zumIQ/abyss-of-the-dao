import { describe, expect, it } from 'vitest';
import * as Effect from 'effect/Effect';

import type { WorkshopTavernCharacterRegexCapture } from '../../adapters';
import type { WorkshopTavernObservedRegexV1 } from '@daoyuan/domain/tavern';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import type { WorkshopTavernPinnedCard } from '../bundle-bindings';
import { planCurrentCharacterReset, type ResetRead } from './reset-plan';

const characterId = 'alice.png';
const removedBook = 'DaoYuan Workshop · removed';
const retainedBook = 'DaoYuan Workshop · retained';
const marker = '[MOD][One][1.0.0][mod:pub.one#0123456789abcdef][entry_one]';

function regex(id: string, scriptName: string): WorkshopTavernObservedRegexV1 {
  return { id, scriptName, enabled: true } as WorkshopTavernObservedRegexV1;
}

function read(overrides: Partial<ResetRead> = {}): ResetRead {
  const removedRecord = {
    kind: 'book',
    worldbookName: removedBook,
    status: 'bound',
    reasons: [],
    owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: true, linkingCardCount: 1 },
    claimantId: characterId,
    ledger: null,
    actions: ['delete'],
  };
  return {
    view: {
      records: [removedRecord],
      observation: {
        scan: {
          characterId,
          cardName: 'Alice',
          bindings: { primary: null, additional: [removedBook] },
          workshopWorldbookNames: [removedBook],
          books: [],
          omittedBookCount: 0,
        },
      },
    },
    books: new Map([[removedBook, { name: removedBook, entries: [], rawFingerprint: '{}', unusableItems: [] }]]),
    ...overrides,
  } as ResetRead;
}

function regexCapture(values: readonly WorkshopTavernObservedRegexV1[]): WorkshopTavernCharacterRegexCapture {
  return {
    regexes: values,
    unusableItems: [],
    target: { avatar: characterId, sessionIndex: 1 },
    rawRegexes: values,
    byId: new Map(values.map((value) => [value.id, { regex: value, raw: value }])),
  } as unknown as WorkshopTavernCharacterRegexCapture;
}

describe('current-character Reset planning', () => {
  it('deletes a linked Workshop book and marker Regex without a readable Ledger', async () => {
    const subject = read({ regexes: regexCapture([regex('regex-workshop', marker), regex('third-party', 'Custom Regex')]) });
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, null));

    expect(plan.deletes).toEqual([removedBook]);
    expect(plan.regexRemovals.map(({ expected }) => expected.id)).toEqual(['regex-workshop']);
    expect(plan.scriptRemovals).toEqual([]);
    expect(plan.summary.coreRestoreAvailable).toBe(false);
  });

  it('deletes a current-card prefix book with a damaged Ledger', async () => {
    const subject = read({
      view: {
        ...read().view,
        records: [{
          ...read().view.records[0]!,
          status: 'invalid',
          reasons: ['invalid-ledger'],
          ledger: null,
        }],
      },
    });
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, null));

    expect(plan.deletes).toEqual([removedBook]);
  });

  it('keeps an extension referenced by a retained readable Ledger', async () => {
    const shared = 'regex-shared';
    const subject = read({
      view: {
        records: [
          {
            kind: 'book', worldbookName: removedBook, status: 'bound', reasons: [],
            owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: true, linkingCardCount: 1 },
            claimantId: characterId,
            ledger: { packages: [{ entries: [{ kind: 'regex', regexId: shared }] }] }, actions: ['delete'],
          },
          {
            kind: 'book', worldbookName: retainedBook, status: 'detached', reasons: [],
            owner: { relation: 'other', displayName: 'Bob', linkedByCurrentCard: false, linkingCardCount: 0 },
            claimantId: 'bob.png',
            ledger: { packages: [{ entries: [{ kind: 'regex', regexId: shared }] }] }, actions: [],
          },
        ],
        observation: { scan: {
          characterId, cardName: 'Alice', bindings: { primary: null, additional: [removedBook] },
          workshopWorldbookNames: [removedBook, retainedBook], books: [], omittedBookCount: 0,
        } },
      },
      books: new Map([
        [removedBook, { name: removedBook, entries: [], rawFingerprint: '{}', unusableItems: [] }],
        [retainedBook, { name: retainedBook, entries: [], rawFingerprint: '{}', unusableItems: [] }],
      ]),
      regexes: regexCapture([regex(shared, marker)]),
    } as unknown as ResetRead);
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, null));

    expect(plan.deletes).toEqual([removedBook]);
    expect(plan.regexRemovals).toEqual([]);
  });

  it('keeps marker Regexes when a retained Ledger is unreadable', async () => {
    const subject = read({
      view: {
        ...read().view,
        records: [
          ...read().view.records,
          {
            kind: 'book', worldbookName: retainedBook, status: 'unreadable', reasons: ['worldbook-unreadable'],
            owner: { relation: 'other', displayName: 'Bob', linkedByCurrentCard: false, linkingCardCount: 1 },
            claimantId: 'bob.png', ledger: null, actions: [],
          },
        ],
        observation: {
          ...read().view.observation,
          scan: {
            ...read().view.observation.scan,
            workshopWorldbookNames: [removedBook, retainedBook],
          },
        },
      },
      regexes: regexCapture([regex('regex-workshop', marker)]),
    });
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, null));

    expect(plan.deletes).toEqual([removedBook]);
    expect(plan.regexRemovals).toEqual([]);
  });

  it('materializes a Card Manifest Worldbook original independently of the Ledger', async () => {
    const currentEntry = { uid: 7, name: 'Entry', content: 'edited', enabled: true } as never;
    const definition = {
      entryId: 'daoyuan.core.entry',
      kind: 'worldbook',
      provenance: 'source-backed',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'worldbook', sourceId: 7, sourceName: 'Entry',
        contentHash: `sha256:${'a'.repeat(64)}`,
      },
    } as never;
    const original = {
      displayName: 'Snow',
      worldbook: { ...createDymodTestWorldbook(), content: 'published', enabled: true },
      images: [],
    };
    const subject = read({
      view: {
        ...read().view,
        observation: {
          ...read().view.observation,
          scan: { ...read().view.observation.scan, bindings: { primary: 'Card', additional: [] } },
        },
      },
      primary: { name: 'Card', entries: [currentEntry], rawFingerprint: '{"entries":{}}', unusableItems: [] },
      books: new Map([['Card', { name: 'Card', entries: [currentEntry], rawFingerprint: '{"entries":{}}', unusableItems: [] }]]),
    });
    const card = {
      coreVersion: '5.7.0', entries: [definition], preinstalledDlcs: [],
      originals: new Map([['daoyuan.core.entry', original]]),
    } as unknown as WorkshopTavernPinnedCard;
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, card));

    expect(plan.summary.coreRestoreAvailable).toBe(true);
    expect(plan.coreWorldbooks).toHaveLength(1);
    expect(plan.coreWorldbooks[0]?.entries[0]?.content).toBe('published');
  });
});
