import { safeFailureCode } from '@daoyuan/cli/failure';
import { blocked, failed } from '@daoyuan/cli/operation';
import type { OperationContext } from '@daoyuan/cli/operation';
import { requireTargetEnvironmentFile, type Target } from '@daoyuan/cli/target';

import { resolveWorkshopPostgresConfiguration } from '../../database/drizzle-config';
import {
  assertWorkshopAdministratorTarget,
  readWorkshopCommandEnvironment,
} from '../../environment/workshop-command-environment';

/** Fixed Workshop tooling codes; anything else may quote driver messages, SQL values or hosts. */
export const WORKSHOP_FAILURE_CODE = /^WORKSHOP_[A-Z_]+$/u;

/**
 * The scrubbed database environment for one target, read from
 * `.env.database.<target>` (or `DAOYUAN_WORKSHOP_DATABASE_ENV_FILE`) exactly
 * as the retired `env:run` wrapper did. `script` names the legacy command
 * whose environment rules apply.
 */
export async function workshopDatabaseEnvironment(
  context: OperationContext,
  target: Target,
  script: string,
): Promise<NodeJS.ProcessEnv> {
  await requireTargetEnvironmentFile({
    workspaceRoot: context.workspaceRoot,
    workspace: 'apps/workshop',
    kind: 'database',
    target,
    override: { name: 'DAOYUAN_WORKSHOP_DATABASE_ENV_FILE', environment: context.environment },
  });
  try {
    return readWorkshopCommandEnvironment({ target, command: [script] }, context.environment, context.workspaceRoot);
  } catch (error) {
    throw blocked(`Workshop ${target} database configuration is invalid: ${
      safeFailureCode(error, WORKSHOP_FAILURE_CODE, 'WORKSHOP_DATABASE_CONFIGURATION_INVALID')}`);
  }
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
      safeFailureCode(error, WORKSHOP_FAILURE_CODE, 'WORKSHOP_ADMIN_TARGET_CHECK_FAILED')}`);
  }
}

export async function workshopDatabaseConnection(context: OperationContext, target: Target, script: string) {
  return resolveWorkshopPostgresConfiguration(target, await workshopDatabaseEnvironment(context, target, script));
}
