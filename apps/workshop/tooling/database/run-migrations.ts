import type { Target } from '@daoyuan/cli/target';
import type { WorkshopPostgresConfiguration } from './drizzle-config';
import { readWorkshopMigrationPlan, type WorkshopMigrationPlan } from '@daoyuan/database/tooling/workshop/migration-contract';
import { formatWorkshopMigrationFailure } from '@daoyuan/database/tooling/workshop/migration-failure-report';
import {
  runWorkshopMigrations,
  type WorkshopMigrationRunResult,
} from '@daoyuan/database/tooling/workshop/safe-migration-runner';
import { withWorkshopAdminSession } from './admin-session';

/** The repository's forward migration plan, for operations that report pending migrations. */
export { readWorkshopMigrationPlan, type WorkshopMigrationPlan };

/**
 * Applies pending forward migrations under the runner's advisory lock. A
 * failure after the runner returned still carries its result, so a cleanup
 * failure report keeps what was applied.
 */
export async function runWorkshopTargetMigrations(
  target: Target,
  connection: WorkshopPostgresConfiguration,
  plan: WorkshopMigrationPlan,
): Promise<WorkshopMigrationRunResult> {
  let completedRun: WorkshopMigrationRunResult | undefined;
  try {
    return await withWorkshopAdminSession('migrate', target, connection, async (session) => {
      completedRun = await runWorkshopMigrations(session, {
        expectedDatabaseName: connection.identity.database,
        ...(connection.candidate
          ? { migrationRole: connection.identity.role }
          : {}),
        plan,
      });
      return completedRun;
    });
  } catch (error) {
    throw new WorkshopTargetMigrationFailure(target, error, completedRun);
  }
}

/** A migration failure whose message never quotes driver messages, SQL values or hosts. */
class WorkshopTargetMigrationFailure extends Error {
  // The formatted report replaces `cause`, which can quote SQL values or hosts; `options` never carries it.
  constructor(
    target: Target,
    cause: unknown,
    completedRun?: WorkshopMigrationRunResult,
    options?: ErrorOptions,
  ) {
    super(formatWorkshopMigrationFailure(target, cause, completedRun).trimEnd(), options);
    this.name = 'WorkshopTargetMigrationFailure';
  }
}
