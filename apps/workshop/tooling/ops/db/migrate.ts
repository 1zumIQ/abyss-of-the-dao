import { defineOperation, failed } from '@daoyuan/cli/operation';
import { readWorkshopMigrationPlan } from '@daoyuan/database/tooling/workshop/migration-contract';

import {
  formatWorkshopRemotePreflightFailure,
  runWorkshopRemoteDatabasePreflight,
} from '../../database/remote-preflight';
import { runWorkshopTargetMigrations } from '../../database/run-migrations';
import { dbMigrateContract } from './contract';
import { workshopDatabaseConnection } from './environment';

export default defineOperation(dbMigrateContract, async ({ target, apply }, context) => {
  const connection = await context.steps.run(
    'resolve-connection',
    async () => workshopDatabaseConnection(context, target, `db:migrate:${target}`),
  );
  const plan = readWorkshopMigrationPlan();
  if (!apply) {
    // The runner reconciles every journal hash before applying; the dry run
    // reports what lies past the observed waterline.
    const evidence = await context.steps.run('read-journal', async () => {
      try {
        return await runWorkshopRemoteDatabasePreflight(target, connection);
      } catch (error) {
        throw failed(formatWorkshopRemotePreflightFailure(error));
      }
    });
    const applied = evidence.data.journal.entryCount;
    if (applied > plan.length) throw failed(`The ${target} journal is ahead of this repository's migrations`);
    const waterline = evidence.data.journal.waterline;
    if (waterline && waterline.hash !== plan[applied - 1]?.hash) {
      throw failed(`The ${target} journal waterline does not match this repository's migration lineage`);
    }
    return {
      status: 'passed',
      data: { target, applied: false, alreadyAppliedCount: applied, pending: plan.slice(applied).map((migration) => migration.tag) },
    };
  }
  const result = await context.steps.run('apply-migrations', () => runWorkshopTargetMigrations(target, connection, plan));
  return {
    status: 'passed',
    data: { target, applied: true, alreadyAppliedCount: result.alreadyAppliedCount, appliedMigrations: result.applied },
  };
});
