import { beforeEach, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import {
  deleteWorkshopCleanupOutbox,
  readWorkshopCleanupOutbox,
  readWorkshopCleanupOutboxPage,
  scheduleAssetGcCleanup,
} from './outbox';

const outboxIds = [1, 2, 3].map((index) => `019b1022-8a8e-7a86-96e8-3d458ac3200${index}`);
const missingOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac3200f';

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();
let testDatabase: WorkshopPGliteTestDatabase;

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
});

it('reads and deletes exactly the named pending rows', async () => {
  for (const [index, outboxId] of outboxIds.entries()) {
    await inTransaction((transaction) => scheduleAssetGcCleanup(transaction, {
      outboxId, privateObjectId: `019b1022-8a8e-7a86-96e8-3d458ac3210${index}`, availableAt: new Date(0),
    }));
  }
  const handoff = [outboxIds[0]!, outboxIds[2]!];

  const read = await inTransaction((transaction) => readWorkshopCleanupOutbox(transaction, [...handoff, missingOutboxId]));
  expect(read.map(({ outboxId }) => outboxId).sort()).toEqual(handoff);

  await inTransaction((transaction) => deleteWorkshopCleanupOutbox(transaction, [...handoff, missingOutboxId]));
  const left = await inTransaction((transaction) => readWorkshopCleanupOutboxPage(transaction, 'asset_gc', 10));
  expect(left.map(({ outboxId }) => outboxId)).toEqual([outboxIds[1]]);
});
