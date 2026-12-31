import fc from 'fast-check';
import jsonPatch from 'fast-json-patch';
import { expect, it } from 'vitest';
import * as z from 'zod';

import { copyPatchJson, evaluateWorkshopEntryPatch } from './apply';
import type { WorkshopEntryPatchJson, WorkshopEntryPatchOperation } from './contracts';

type Transfer = Extract<WorkshopEntryPatchOperation, { from: string }>;

const original: WorkshopEntryPatchJson = {
  pages: [{ title: 'Appendix', parts: [1, 2] }, { title: 'One' }, 'Two', null],
  order: { first: 'One', rest: ['Two', ['Three']] },
};
const location = fc.array(
  fc.constantFrom('pages', 'order', 'parts', 'rest', 'title', 'first', '0', '1', '2', '7', '-'),
  { minLength: 1, maxLength: 4 },
).map(tokens => `/${tokens.join('/')}`);
const transfer: fc.Arbitrary<Transfer> = fc.record({ op: fc.constantFrom('move', 'copy'), from: location, path: location });

/** What fast-json-patch makes of one operation. Patches were signed against its moves and copies. */
function libraryResult(document: WorkshopEntryPatchJson, operation: Transfer): WorkshopEntryPatchJson | null {
  try {
    return jsonPatch.applyOperation(copyPatchJson(document), { ...operation }, true).newDocument;
  } catch {
    return null;
  }
}

it('gives every sequence of moves and copies fast-json-patch accepts the same result', () => {
  fc.assert(fc.property(fc.array(transfer, { minLength: 40, maxLength: 80 }), operations => {
    const patch: Transfer[] = [];
    let expected: WorkshopEntryPatchJson = original;
    for (const operation of operations) {
      const next = libraryResult(expected, operation);
      if (next === null) continue;
      expected = next;
      patch.push(operation);
    }
    fc.pre(patch.length > 0);
    expect(evaluateWorkshopEntryPatch({ original, patch, identityPointers: [], contentSchema: z.unknown() }))
      .toEqual({ ok: true, content: expected });
  }), { seed: 1553, numRuns: 300 });
});
