import { createOpeningDraft } from '@daoyuan/domain/opening/draft';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { OpeningStorageError, createOpeningDraftStore, openingDraftKey } from './chat-draft';

/** In-memory Storage: one browser profile shared by every tab. */
class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

const target = { avatar: 'same-name:card.png', chatId: 'chat:one' };
const drafts = [0, 1, 2, 3, 4].map((step) => {
  const values = createOpeningDraft();
  values.protagonist.identity = `identity ${step}`;
  return { values, step, pending: null };
});

/** The bytes a fresh tab stores for each draft. */
const storedBytes = drafts.map((draft) => {
  const scratch = new MemoryStorage();
  createOpeningDraftStore(scratch, target).save(draft);
  return scratch.getItem(openingDraftKey(target));
});

type Operation =
  | Readonly<{ tab: 0 | 1; kind: 'load' | 'reset' }>
  | Readonly<{ tab: 0 | 1; kind: 'save'; draft: number }>
  | Readonly<{ kind: 'corrupt'; raw: string }>;

// Saves of few drafts dominate, so two tabs often race to store the same or different bytes.
const operationArb: fc.Arbitrary<Operation> = fc.oneof(
  { weight: 2, arbitrary: fc.record({ tab: fc.constantFrom<0 | 1>(0, 1), kind: fc.constantFrom<'load' | 'reset'>('load', 'load', 'reset') }) },
  { weight: 5, arbitrary: fc.record({ tab: fc.constantFrom<0 | 1>(0, 1), kind: fc.constant<'save'>('save'), draft: fc.nat({ max: 2 }) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant<'corrupt'>('corrupt'), raw: fc.constantFrom('{', '{"schemaVersion":99,"data":{}}', '[]', 'null') }) },
);

describe('chat-scoped opening drafts', () => {
  it('never overwrites a stored draft a tab has not read, never calls bytes already stored a conflict, and every confirmed save reads back', () => {
    fc.assert(
      fc.property(fc.array(operationArb, { maxLength: 16, size: 'max' }), (operations) => {
        const storage = new MemoryStorage();
        const key = openingDraftKey(target);
        const tabs = [createOpeningDraftStore(storage, target), createOpeningDraftStore(storage, target)];
        // What each tab last read or wrote; undefined until its first read.
        const seen: (string | null | undefined)[] = [undefined, undefined];
        for (const operation of operations) {
          const before = storage.getItem(key);
          if (operation.kind === 'corrupt') {
            storage.setItem(key, operation.raw);
            continue;
          }
          const tab = tabs[operation.tab]!;
          try {
            if (operation.kind === 'save') tab.save(drafts[operation.draft]!);
            else if (operation.kind === 'load') tab.load();
            else tab.reset();
          } catch (error) {
            expect(error).toBeInstanceOf(OpeningStorageError);
            expect(storage.getItem(key)).toBe(before);
            // Bytes already stored are confirmed, never reported as another tab's change.
            if (operation.kind === 'save' && (error as OpeningStorageError).code === 'conflict') {
              expect(before).not.toBe(storedBytes[operation.draft]);
            }
            if (operation.kind === 'load') seen[operation.tab] = before;
            continue;
          }
          const after = storage.getItem(key);
          if (operation.kind === 'save') {
            // A tab writes over only what it last saw, or confirms bytes already there.
            const observed = seen[operation.tab] === undefined ? before : seen[operation.tab];
            expect([observed, after]).toContain(before);
            expect(createOpeningDraftStore(storage, target).load()).toEqual(drafts[operation.draft]);
          }
          seen[operation.tab] = after;
        }
      }),
      { numRuns: 200, seed: 20261234 },
    );
  });

  it('keys drafts by card and chat without letting a separator in either collide', () => {
    const partArb = fc.string({ maxLength: 6 }).map((value) => value.replace(/[\uD800-\uDFFF]/gu, ''));
    fc.assert(
      fc.property(partArb, partArb, partArb, partArb, (leftAvatar, leftChat, rightAvatar, rightChat) => {
        const same = leftAvatar === rightAvatar && leftChat === rightChat;
        expect(openingDraftKey({ avatar: leftAvatar, chatId: leftChat }) === openingDraftKey({ avatar: rightAvatar, chatId: rightChat }))
          .toBe(same);
      }),
      { numRuns: 300, seed: 20261235 },
    );
  });
});
