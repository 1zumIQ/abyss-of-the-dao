import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { afterEach, expect, it, vi } from 'vitest';

import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';

import { createWorkshopValidationReconciler, type UnsettledValidationRun } from './workflow-start';

const deadlineAt = new Date('2026-11-13T12:03:00.000Z');
const run = {
  validationRunId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
  status: 'queued',
  workflowRunId: null,
  deadlineAt,
} satisfies UnsettledValidationRun;

/**
 * A database whose run changed before the settlement read it, so nothing
 * settles; it records the row condition each settlement read under.
 */
function changedRunDatabase() {
  const conditions: string[] = [];
  const transaction = {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: async (condition: SQL) => {
            conditions.push(new PgDialect().sqlToQuery(condition).sql);
            return [];
          },
        }),
      }),
    }),
  };
  const database = {
    transaction: <Result>(body: (tx: typeof transaction) => Promise<Result>) => body(transaction),
  };
  const runDatabaseOperation = vi.fn((operation: (db: typeof database) => Promise<unknown>) => operation(database));
  return { conditions, runDatabaseOperation };
}

function reconcilerOn(database: ReturnType<typeof changedRunDatabase>) {
  return createWorkshopValidationReconciler({
    runDatabaseOperation: database.runDatabaseOperation as unknown as WorkshopDatabaseExecutor,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

it('leaves a run before its deadline to its Workflow status', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(deadlineAt.getTime() - 1);
  const database = changedRunDatabase();
  await expect(reconcilerOn(database).settleExpired(run)).resolves.toBe(false);
  expect(database.runDatabaseOperation).not.toHaveBeenCalled();
});

it.each([0, 60_000])('settles a run %i ms past its deadline under the database deadline', async (late) => {
  vi.spyOn(Date, 'now').mockReturnValue(deadlineAt.getTime() + late);
  const database = changedRunDatabase();
  // The deadline decides the run even when another settlement won, so its
  // Workflow status is not read.
  await expect(reconcilerOn(database).settleExpired(run)).resolves.toBe(true);
  expect(database.runDatabaseOperation).toHaveBeenCalledOnce();
  expect(database.conditions).toEqual([
    expect.stringContaining('"workshop_validation_runs"."deadline_at" <= statement_timestamp()'),
  ]);
});
