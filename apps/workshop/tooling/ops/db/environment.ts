import { blocked, failed } from '@daoyuan/cli/operation';
import type { OperationContext } from '@daoyuan/cli/operation';
import type { Target } from '@daoyuan/cli/target';

import { resolveWorkshopPostgresConfiguration } from '../../database/drizzle-config';
import {
  assertWorkshopAdministratorTarget,
  readWorkshopCommandEnvironment,
} from '../../environment/run-workshop-command';

/**
 * The scrubbed database environment for one target, read from
 * `.env.database.<target>` exactly as the legacy `env:run` wrapper reads it.
 * `script` names the legacy command whose environment rules apply.
 */
export function workshopDatabaseEnvironment(
  context: OperationContext,
  target: Target,
  script: string,
): NodeJS.ProcessEnv {
  try {
    return readWorkshopCommandEnvironment({ target, command: [script] }, context.environment, context.workspaceRoot);
  } catch (error) {
    if (error instanceof Error && error.message === 'WORKSHOP_DATABASE_ENV_FILE_UNREADABLE') {
      throw blocked(`apps/workshop/.env.database.${target} is missing or unreadable`, {
        missing: [`apps/workshop/.env.database.${target}`],
      });
    }
    throw blocked(`Workshop ${target} database configuration is invalid: ${
      workshopFailureCode(error, 'WORKSHOP_DATABASE_CONFIGURATION_INVALID')}`);
  }
}

/**
 * Workshop tooling reports fixed `WORKSHOP_*` codes; anything else may quote
 * driver messages, SQL values or hosts and is replaced by `fallback`.
 */
export function workshopFailureCode(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    && /^WORKSHOP_[A-Z_]+$/u.test(error.code)) return error.code;
  return error instanceof Error && /^WORKSHOP_[A-Z_]+$/u.test(error.message) ? error.message : fallback;
}

/** Confirms the connection reaches the expected read-write target before an administrator write. */
export async function checkWorkshopAdministratorTarget(
  target: Target,
  environment: NodeJS.ProcessEnv,
): Promise<void> {
  try {
    await assertWorkshopAdministratorTarget(target, environment);
  } catch (error) {
    throw failed(`Workshop ${target} administrator target check failed: ${
      workshopFailureCode(error, 'WORKSHOP_ADMIN_TARGET_CHECK_FAILED')}`);
  }
}

export function workshopDatabaseConnection(context: OperationContext, target: Target, script: string) {
  return resolveWorkshopPostgresConfiguration(target, workshopDatabaseEnvironment(context, target, script));
}
