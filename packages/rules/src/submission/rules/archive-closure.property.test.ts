import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  createValidScriptValidationDraft,
  createValidValidationSnapshot,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';

import { packageLocator } from '../findings';
import { archiveClosureRule } from './archive-closure';

const ORDERING_KEYS = ['worldbookOrder', 'regexOrder', 'scriptOrder', 'styleOrder'] as const;
type OrderingKey = typeof ORDERING_KEYS[number];

function entryId(index: number): string {
  return `entry_01890d57-02d8-7cc1-98a2-${index.toString(16).padStart(12, '0')}`;
}

/**
 * A Draft with several Worldbook and script entries, its orderings in any
 * order, and at most one ordering broken by a missing, repeated or foreign ID.
 */
const caseArb = fc.record({
  worldbooks: fc.nat(3),
  scripts: fc.nat(3),
  shuffle: fc.array(fc.nat(), { minLength: 16, maxLength: 16 }),
  defect: fc.option(fc.record({
    key: fc.constantFrom<OrderingKey>(...ORDERING_KEYS),
    kind: fc.constantFrom('missing' as const, 'repeated' as const, 'foreign' as const),
    at: fc.nat(),
  }), { nil: null }),
});

function shuffled<Value>(values: readonly Value[], keys: readonly number[]): Value[] {
  return values
    .map((value, index) => ({ value, key: keys[index % keys.length]! + index / 100 }))
    .sort((left, right) => left.key - right.key)
    .map(({ value }) => value);
}

describe('archive submission closure', () => {
  it('reports exactly the ordering that is not a permutation of its own kinds, whatever order the others list', async () => {
    await fc.assert(
      fc.asyncProperty(caseArb, async ({ worldbooks, scripts, shuffle, defect }) => {
        const base = createValidScriptValidationDraft();
        const worldbookEntry = base.entries[validationTestIds.entryId]!;
        const scriptEntry = base.entries[validationTestIds.scriptEntryId]!;
        const worldbookIds = [validationTestIds.entryId, ...Array.from({ length: worldbooks }, (_, i) => entryId(i))];
        const scriptIds = [validationTestIds.scriptEntryId, ...Array.from({ length: scripts }, (_, i) => entryId(10 + i))];
        const snapshot = createValidValidationSnapshot({
          draft: {
            ...base,
            entries: Object.fromEntries([
              ...worldbookIds.map((id, index) => {
                // Each Worldbook entry keeps its own numeric Tavern ID.
                const copy = structuredClone(worldbookEntry);
                (copy as { content: { worldbook: { id: number } } }).content.worldbook.id += index;
                return [id, copy] as const;
              }),
              ...scriptIds.map((id) => [id, scriptEntry] as const),
            ]),
            ordering: {
              ...base.ordering,
              worldbookOrder: shuffled(worldbookIds, shuffle),
              scriptOrder: shuffled(scriptIds, shuffle.slice(4)),
            },
          },
        });
        const ordering = snapshot.draft.data.ordering;

        if (defect !== null) {
          const order = [...ordering[defect.key]];
          const foreign = defect.key === 'worldbookOrder' ? scriptIds[0]! : worldbookIds[0]!;
          if (defect.kind === 'foreign' || order.length === 0) order.splice(defect.at % (order.length + 1), 0, foreign);
          else if (defect.kind === 'missing') order.splice(defect.at % order.length, 1);
          else order.push(order[defect.at % order.length]!);
          ordering[defect.key] = order;
        }

        const reported = (await archiveClosureRule.evaluate(snapshot))
          .filter(({ code }) => code.endsWith('_order_incomplete'))
          .map(({ locator }) => locator);
        expect(reported).toEqual(defect === null ? [] : [packageLocator(`/ordering/${defect.key}`)]);
      }),
      { numRuns: 100, seed: 20261239 },
    );
  });
});
