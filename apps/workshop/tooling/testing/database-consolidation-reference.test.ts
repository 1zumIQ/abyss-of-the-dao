import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { readWorkshopConsolidationReference } from './database-consolidation-reference';

function sha256Json(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

describe('Workshop consolidation catalog reference', () => {
  it('is internally complete at the target column and trigger boundaries', async () => {
    const reference = await readWorkshopConsolidationReference();

    expect(reference.target.catalogSummary.tables.count).toBe(42);
    expect(reference.target.catalogSummary.functions.count).toBe(83);
    expect(reference.target.columns).toHaveLength(
      reference.target.catalogSummary.columns.count,
    );
    expect(reference.target.retainedTriggers).toHaveLength(
      reference.target.catalogSummary.triggers.count,
    );
    expect(new Set(reference.target.columns.map(({ key }) => key)).size)
      .toBe(reference.target.columns.length);
    expect(new Set(reference.target.retainedTriggers.map(({ key }) => key)).size)
      .toBe(reference.target.retainedTriggers.length);
    expect(reference.target.retainedTriggers.every((trigger) =>
      trigger.key === JSON.stringify([
        trigger.tableName,
        trigger.triggerName,
      ])
      && trigger.callsFunction.startsWith('workshop_')
      && trigger.owningInvariant.length > 0
    )).toBe(true);
  });

  it('binds every reviewed source-to-target difference to one hash', async () => {
    const reference = await readWorkshopConsolidationReference();

    expect(reference.reviewedDifferences.entries).toHaveLength(
      reference.reviewedDifferences.count,
    );
    expect(sha256Json(reference.reviewedDifferences.entries)).toBe(
      reference.reviewedDifferences.sha256,
    );
  });
});
