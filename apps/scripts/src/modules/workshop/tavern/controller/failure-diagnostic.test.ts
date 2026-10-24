import { describe, expect, it } from 'vitest';
import { WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT } from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import { applyPersistenceEvidence, wireFailureEvidence, type ApplyWriteRecord } from './failure-diagnostic';

describe('wire failure evidence', () => {
  it('keeps the terminal write and the full confirmed count when writes exceed the limit', () => {
    const writes: ApplyWriteRecord[] = [
      ...Array.from({ length: 17 }, () => ({ target: 'primary-worldbook' as const, outcome: 'confirmed' as const, elapsedMs: 1 })),
      { target: 'managed-worldbook', outcome: 'conflict-not-applied', elapsedMs: 2 },
    ];
    const { persistence } = wireFailureEvidence({ persistence: applyPersistenceEvidence(writes, false) });

    expect(persistence).toMatchObject({
      status: 'recorded',
      completion: 'partial-confirmed',
      confirmedWriteCount: 17,
      omittedWriteCount: 2,
    });
    if (persistence?.status !== 'recorded') throw new TypeError('Expected recorded persistence');
    expect(persistence.writes).toHaveLength(WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT);
    expect(persistence.writes.at(-1)).toEqual({ target: 'managed-worldbook', outcome: 'conflict-not-applied', elapsedMs: 2 });
  });

  it('reports confirmed writes that stopped before the rest were submitted as partial', () => {
    const writes: ApplyWriteRecord[] = [
      { target: 'character-regexes', outcome: 'confirmed', elapsedMs: 3 },
    ];
    // The session closed after the first write, before the Worldbook writes.
    expect(applyPersistenceEvidence(writes, false).completion).toBe('partial-confirmed');
    expect(applyPersistenceEvidence(writes, true).completion).toBe('confirmed');
  });
});
