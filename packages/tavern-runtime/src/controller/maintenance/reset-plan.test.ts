import { describe, expect, it } from 'vitest';
import * as Effect from 'effect/Effect';
import { CardOriginalsLoadError } from '@daoyuan/card-data/card-originals';

import type { WorkshopTavernCharacterRegexCapture } from '../../adapters';
import type { WorkshopTavernObservedRegexV1 } from '@daoyuan/domain/tavern';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import type { WorkshopTavernPinnedCard } from '../bundle-bindings';
import { verifyResetResult } from './reset-apply';
import { planCurrentCharacterReset, resetFactsMatch, type ResetRead } from './reset-plan';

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
    exclusiveToCurrentCard: true,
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
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, 'card-unrecognized', true));

    expect(plan.deletes).toEqual([removedBook]);
    expect(plan.regexRemovals.map(({ expected }) => expected.id)).toEqual(['regex-workshop']);
    expect(plan.scriptRemovals).toEqual([]);
    expect(plan.summary).toMatchObject({ coreRestoreAvailable: false, gaps: ['card-unrecognized'] });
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
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, 'card-unrecognized', true));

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
            claimantId: characterId, exclusiveToCurrentCard: true,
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
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, 'card-unrecognized', true));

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
            claimantId: 'bob.png', ledger: null, exclusiveToCurrentCard: false, actions: [],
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
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, 'card-unrecognized', true));

    expect(plan.deletes).toEqual([removedBook]);
    expect(plan.regexRemovals).toEqual([]);
    expect(plan.summary.gaps).toContain('regex-owner-unknown');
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
      originals: { status: 'loaded', originals: new Map([['daoyuan.core.entry', original]]) },
    } as unknown as WorkshopTavernPinnedCard;
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, card, true));

    expect(plan.summary.coreRestoreAvailable).toBe(true);
    expect(plan.summary).not.toHaveProperty('gaps');
    expect(plan.coreWorldbooks).toHaveLength(1);
    expect(plan.coreWorldbooks[0]?.entries[0]?.content).toBe('published');
    expect(plan.coreWorldbooks[0]?.changes).toEqual([
      { uid: 7, expectedEnabled: true, enabled: true, entry: expect.objectContaining({ uid: 7, content: 'published' }) },
    ]);

    // An older owner bridge can only replace the whole book, so nothing is restored there.
    const older = await Effect.runPromise(planCurrentCharacterReset(subject, card, false));
    expect(older.coreWorldbooks).toEqual([]);
    expect(older.summary).toMatchObject({
      coreWorldbookEntries: 0, coreRestoreAvailable: false, gaps: ['primary-worldbook-unavailable'],
    });

    // Originals that could not be downloaded restore nothing, and the plan says so.
    const offline = await Effect.runPromise(planCurrentCharacterReset(
      subject,
      { ...card, originals: { status: 'unavailable', error: new CardOriginalsLoadError('network', 'offline') } },
      true,
    ));
    expect(offline.coreWorldbooks).toEqual([]);
    expect(offline.summary).toMatchObject({
      coreWorldbookEntries: 0, coreRestoreAvailable: false, gaps: ['originals-unavailable'],
    });

    // A UID another entry also holds does not name the built-in entry.
    const primary = subject.primary!;
    const twin = { ...primary, entries: [...primary.entries, { ...primary.entries[0]!, content: 'mine' }] };
    const ambiguous = await Effect.runPromise(planCurrentCharacterReset({ ...subject, primary: twin }, card, true));
    expect(ambiguous.coreWorldbooks).toEqual([]);
  });

  it('keeps a book this card claims while another card links it or its links are unknown', async () => {
    const [record] = read().view.records;
    const subject = read({ view: { ...read().view, records: [{ ...record!, exclusiveToCurrentCard: false }] } });
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, 'card-unrecognized', true));
    expect(plan.deletes).toEqual([]);
    expect(plan.kept).toEqual([removedBook]);
    expect(plan.targetBindings.additional).toEqual([]);
  });
});

const scriptId = '123e4567-e89b-42d3-a456-426614174003';
const coreScriptId = '123e4567-e89b-42d3-a456-426614174004';
type RawScript = { id: string; content: string; enabled: boolean; data: Record<string, unknown>; button: { enabled: boolean; buttons: unknown[] } };
function script(id: string, overrides: Partial<RawScript> = {}) {
  return { type: 'script', id, name: id === coreScriptId ? 'Core' : 'Mine', content: 'start()', info: '', enabled: true,
    data: {}, button: { enabled: true, buttons: [] }, export_with: { data: true, button: true }, ...overrides };
}
function scriptCapture(scripts: readonly ReturnType<typeof script>[], overrides: object = {}): ResetRead['scripts'] {
  return {
    rawTrees: scripts,
    trees: scripts.map(({ type: _type, ...value }) => ({ kind: 'script', script: value })),
    unusableItems: [], activationSafe: true, synchronized: true, containerWritable: true,
    helperIdentifiesCharacter: true, hostScriptIds: [], hostScriptIdsComplete: true,
    target: { avatar: characterId, sessionIndex: 1 },
    ...overrides,
  } as unknown as ResetRead['scripts'];
}
const scriptCard = {
  coreVersion: '5.7.0', preinstalledDlcs: [],
  entries: [{ entryId: 'daoyuan.core.script', kind: 'script', provenance: 'source-backed', defaultEnabled: true,
    sourceBinding: { sourceType: 'script', sourceId: coreScriptId, sourceName: 'Core', contentHash: `sha256:${'a'.repeat(64)}` } }],
  originals: { status: 'loaded', originals: new Map([['daoyuan.core.script', {
    name: 'Core', content: 'published()', info: '', button: { enabled: true, buttons: [] }, data: { signed: 1 }, export_with: { data: true, button: true },
  }]]) },
} as unknown as WorkshopTavernPinnedCard;

describe('current-character Reset and running scripts', () => {
  const started = { data: { played: 3 }, button: { enabled: true, buttons: [{ name: 'Open', visible: true }] } };
  /** The final read after the reset: the book is gone, and the collection is as given. */
  const after = (scripts: readonly ReturnType<typeof script>[]) => {
    const base = read({ scripts: scriptCapture(scripts), books: new Map() });
    const { observation } = base.view;
    return { ...base, view: { ...base.view, currentCard: { ...base.view.currentCard, healthy: true }, observation: { ...observation, scan: {
      ...observation.scan, bindings: { primary: null, additional: [] }, workshopWorldbookNames: [],
    } } } };
  };

  it('replaces a restored script with its published content, data included', async () => {
    const subject = read({ scripts: scriptCapture([script(coreScriptId, started)]) });
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, scriptCard, true));
    expect(plan.coreScriptUpdates).toMatchObject([{ script: { id: coreScriptId, content: 'published()', data: { signed: 1 } } }]);
  });

  it('accepts what a started script rewrites and rejects changed code or switches', async () => {
    const subject = read({ scripts: scriptCapture([script(scriptId), script(coreScriptId)]) });
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, scriptCard, true));
    const restored = (overrides = {}) => script(coreScriptId, { content: 'published()', ...overrides });

    expect(() => { verifyResetResult(plan, after([script(scriptId, started), restored(started)])); }).not.toThrow();
    expect(() => { verifyResetResult(plan, after([script(scriptId, { content: 'other()' }), restored()])); }).toThrow(/scripts/u);
    expect(() => { verifyResetResult(plan, after([script(scriptId, { enabled: false }), restored()])); }).toThrow(/scripts/u);
    expect(() => { verifyResetResult(plan, after([script(scriptId), restored({ content: 'start()' })])); }).toThrow(/core/u);
    expect(() => { verifyResetResult(plan, after([script(scriptId), restored({ enabled: false })])); }).toThrow(/core/u);
    expect(() => { verifyResetResult(plan, after([restored()])); }).toThrow(/scripts/u);
  });

  it('stays current while a kept script saves its data, and turns stale when content it would lose changes', async () => {
    const subject = read({ scripts: scriptCapture([script(scriptId), script(coreScriptId)]) });
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, scriptCard, true));
    const matches = (scripts: readonly ReturnType<typeof script>[]) => (
      Effect.runPromise(resetFactsMatch(plan, { ...subject, scripts: scriptCapture(scripts) }))
    );
    expect(await matches([script(scriptId, started), script(coreScriptId)])).toBe(true);
    expect(await matches([script(scriptId, { content: 'other()' }), script(coreScriptId)])).toBe(false);
    // The restore replaces this script's data, so data saved since the preview is not discarded unseen.
    expect(await matches([script(scriptId), script(coreScriptId, started)])).toBe(false);
  });

  it.each([
    [{ synchronized: false }, 'character-scripts-unsynchronized'],
    [{ containerWritable: false }, 'target-scripts-not-writable'],
    [{ helperIdentifiesCharacter: false }, 'character-scripts-namesake'],
    [{ activationSafe: false }, 'target-scripts-not-writable'],
  ] as const)('refuses a script write the owner would refuse, but not a plan without one: %o', async (state, reason) => {
    const subject = read({ scripts: scriptCapture([script(coreScriptId)], state) });
    await expect(Effect.runPromise(planCurrentCharacterReset(subject, scriptCard, true)))
      .rejects.toMatchObject({ code: 'host-incompatible', diagnostic: { field: 'character-scripts', reason } });
    const plan = await Effect.runPromise(planCurrentCharacterReset(subject, 'card-unrecognized', true));
    expect(plan.deletes).toEqual([removedBook]);
  });
});
