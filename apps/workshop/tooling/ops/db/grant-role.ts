import { safeFailureCode } from '@daoyuan/cli/failure';
import { defineOperation, failed } from '@daoyuan/cli/operation';
import { dbGrantRoleContract } from '@daoyuan/ops-cli/contracts/db';

import { runWorkshopRoleGrant } from '../../identity/grant-role';
import {
  checkWorkshopAdministratorTarget,
  WORKSHOP_FAILURE_CODE,
  workshopDatabaseEnvironment,
} from './environment';

export default defineOperation(dbGrantRoleContract, async ({ target, publisherId, role, apply }, context) => {
  const environment = await context.steps.run(
    'resolve-connection',
    async () => workshopDatabaseEnvironment(context, target, role === 'admin' ? 'db:grant-admin' : 'db:grant-moderator'),
  );
  await context.steps.run('check-read-write-target', () => checkWorkshopAdministratorTarget(target, environment));
  const outcome = await context.steps.run(apply ? 'apply-grant' : 'plan-grant', async () => {
    try {
      return await runWorkshopRoleGrant({ apply, environment: target, role, targetPublisherId: publisherId }, environment);
    } catch (error) {
      throw failed(`Workshop operator role grant failed: ${safeFailureCode(error, WORKSHOP_FAILURE_CODE, 'WORKSHOP_OPERATOR_ROLE_GRANT_FAILED')}`);
    }
  });
  return { status: 'passed', data: { target, ...outcome, applied: outcome.mode === 'applied' } };
});
