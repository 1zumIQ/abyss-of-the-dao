import { describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { createReleaseBaselineTestFixture } from '@daoyuan/domain/submission/testing/validation-fixtures';

import { readReleaseDiffBaseline } from './release-baseline';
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

describe('Draft and Review diff baseline', () => {
  it('returns the verified content of the snapshot read for the requested release', async () => {
    await expect(runPromise(readReleaseDiffBaseline(transactionReturning([row()]), address))).resolves.toEqual({
      content,
      storedContent: { envelope: row().snapshotEnvelope, sha256: row().snapshotHash },
    });
    await expect(runPromise(readReleaseDiffBaseline(transactionReturning([row()]), {
      ...address,
      baseReleaseId: '019b1022-8a8e-7a86-96e8-3d458ac37903',
    }))).resolves.toBeNull();
    await expect(runPromise(readReleaseDiffBaseline(transactionReturning([]), address))).resolves.toBeNull();
  });
});
