import { describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { createReleaseBaselineTestFixture } from '@daoyuan/domain/submission/testing/validation-fixtures';

import { readDraftDiffBaseline } from './content-diff-baseline';
import { runPromise } from '@daoyuan/effect-kit/run';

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

describe('Workshop Draft diff baseline', () => {
  it('returns the verified content of the snapshot read for the requested release', async () => {
    await expect(runPromise(readDraftDiffBaseline(transactionReturning([row()]), address))).resolves.toEqual(content);
    await expect(runPromise(readDraftDiffBaseline(transactionReturning([row()]), {
      ...address,
      baseReleaseId: '019b1022-8a8e-7a86-96e8-3d458ac37903',
    }))).resolves.toBeNull();
    await expect(runPromise(readDraftDiffBaseline(transactionReturning([]), address))).resolves.toBeNull();
  });
});
