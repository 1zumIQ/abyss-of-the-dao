import { defineOperation, failed } from '@daoyuan/cli/operation';
import {
  readWorkshopMigrationPlan,
  type WorkshopMigrationPlan,
} from '@daoyuan/database/tooling/workshop/migration-contract';
import { dbMigrateContract } from '@daoyuan/ops-cli/contracts/db';

import {
  formatWorkshopRemotePreflightFailure,
  runWorkshopRemoteDatabasePreflight,
} from '../../database/remote-preflight';
import { runWorkshopTargetMigrations } from '../../database/run-migrations';
import { workshopDatabaseConnection } from './environment';

/**
 * Migrations past an observed journal waterline. The runner reconciles every
 * journal hash before applying; the dry run checks the count and waterline.
 */
export function pendingWorkshopMigrations(
  target: 'preview' | 'production',
  plan: WorkshopMigrationPlan,
  journal: Readonly<{ entryCount: number; waterline: Readonly<{ hash: string }> | null }>,
) {
  const applied = journal.entryCount;
  if (applied > plan.length) throw failed(`The ${target} journal is ahead of this repository's migrations`);
  if (journal.waterline && journal.waterline.hash !== plan[applied - 1]?.hash) {
    throw failed(`The ${target} journal waterline does not match this repository's migration lineage`);
  }
  return { alreadyAppliedCount: applied, pending: plan.slice(applied).map((migration) => migration.tag) };
}

export default defineOperation(dbMigrateContract, async ({ target, apply }, context) => {
  const connection = await context.steps.run(
    'resolve-connection',
    async () => workshopDatabaseConnection(context, target, `db:migrate:${target}`),
  );
  const plan = readWorkshopMigrationPlan();
  if (!apply) {
    const evidence = await context.steps.run('read-journal', async () => {
      try {
        return await runWorkshopRemoteDatabasePreflight(target, connection);
      } catch (error) {
        throw failed(formatWorkshopRemotePreflightFailure(error));
      }
    });
    return { status: 'passed', data: { target, applied: false, ...pendingWorkshopMigrations(target, plan, evidence.data.journal) } };
  }
  const result = await context.steps.run('apply-migrations', () => runWorkshopTargetMigrations(target, connection, plan));
  return {
    status: 'passed',
    data: { target, applied: true, alreadyAppliedCount: result.alreadyAppliedCount, appliedMigrations: result.applied },
  };
});
