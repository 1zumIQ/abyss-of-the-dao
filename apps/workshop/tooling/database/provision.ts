import { safeFailureCode } from '@daoyuan/cli/failure';
import { blocked, failed } from '@daoyuan/cli/operation';
import { requireTargetEnvironmentFile, type Target } from '@daoyuan/cli/target';
import type { DatabaseProvision, ProvisionContext } from '@daoyuan/app-manifest/provisions';

import {
  assertWorkshopAdministratorTarget,
  readWorkshopCommandEnvironment,
} from '../environment/workshop-command-environment';
import { resolveWorkshopPostgresConfiguration, type WorkshopPostgresConfiguration } from './drizzle-config';
import { formatWorkshopRemoteCatalogFailure, runWorkshopRemoteCatalogVerification } from './remote-catalog-verifier';
import { formatWorkshopRemotePreflightFailure, runWorkshopRemoteDatabasePreflight } from './remote-preflight';
import { readWorkshopMigrationPlan, runWorkshopTargetMigrations, type WorkshopMigrationPlan } from './run-migrations';

/** Fixed Workshop tooling codes; anything else may quote driver messages, SQL values or hosts. */
export const WORKSHOP_FAILURE_CODE = /^WORKSHOP_[A-Z_]+$/u;

/**
 * The scrubbed database environment for one target, read from
 * `.env.database.<target>` (or `DAOYUAN_WORKSHOP_DATABASE_ENV_FILE`).
 */
export async function workshopDatabaseEnvironment(
  target: Target,
  context: ProvisionContext,
): Promise<NodeJS.ProcessEnv> {
  await requireTargetEnvironmentFile({
    workspaceRoot: context.workspaceRoot,
    workspace: 'apps/workshop',
    kind: 'database',
    target,
    override: { name: 'DAOYUAN_WORKSHOP_DATABASE_ENV_FILE', environment: context.environment },
  });
  try {
    return readWorkshopCommandEnvironment(target, context.environment, context.workspaceRoot);
  } catch (error) {
    throw blocked(`Workshop ${target} database configuration is invalid: ${
      safeFailureCode(error, WORKSHOP_FAILURE_CODE, 'WORKSHOP_DATABASE_CONFIGURATION_INVALID')}`);
  }
}

export async function workshopWritableDatabaseEnvironment(
  target: Target,
  context: ProvisionContext,
): Promise<NodeJS.ProcessEnv> {
  const environment = await workshopDatabaseEnvironment(target, context);
  try {
    await assertWorkshopAdministratorTarget(target, environment);
    return environment;
  } catch (error) {
    throw failed(`Workshop ${target} database target check failed: ${
      safeFailureCode(error, WORKSHOP_FAILURE_CODE, 'WORKSHOP_DATABASE_TARGET_CHECK_FAILED')}`);
  }
}

/** The Workshop Postgres database for the `db` commands. */
export const workshopDatabase = {
  async connection(target, context) {
    return resolveWorkshopPostgresConfiguration(target, await workshopDatabaseEnvironment(target, context));
  },
  async preflight(target, connection) {
    try {
      return await runWorkshopRemoteDatabasePreflight(target, connection);
    } catch (error) {
      throw failed(formatWorkshopRemotePreflightFailure(error));
    }
  },
  migrationPlan: readWorkshopMigrationPlan,
  migrate: runWorkshopTargetMigrations,
  async verifyRemote(target, connection) {
    try {
      return await runWorkshopRemoteCatalogVerification(target, connection);
    } catch (error) {
      throw failed(formatWorkshopRemoteCatalogFailure(error));
    }
  },
} satisfies DatabaseProvision<WorkshopPostgresConfiguration, WorkshopMigrationPlan>;
