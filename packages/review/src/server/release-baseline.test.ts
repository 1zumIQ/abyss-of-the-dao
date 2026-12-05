import { describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { createReleaseBaselineTestFixture } from '@daoyuan/domain/submission/testing/validation-fixtures';

import { createDrizzleWorkshopContentDiffBaselinePort } from './drizzle-baseline';

const { content, address, row } = createReleaseBaselineTestFixture();

function transactionReturning(rows: readonly unknown[]) {
  return {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: async () => rows,
        }),
      }),
    }),
  } as unknown as WorkshopDatabaseTransaction;
}

describe('PackageRelease-backed review baseline', () => {
  it('returns the verified content of the snapshot read for the requested release', async () => {
    const baseline = createDrizzleWorkshopContentDiffBaselinePort();

    await expect(baseline.readBaseline(transactionReturning([row()]), address)).resolves.toEqual(content);
    await expect(baseline.readBaseline(transactionReturning([row()]), {
      ...address,
      baseReleaseId: '019b1022-8a8e-7a86-96e8-3d458ac37903',
    })).resolves.toBeNull();
    await expect(baseline.readBaseline(transactionReturning([]), address)).resolves.toBeNull();
  });
});
