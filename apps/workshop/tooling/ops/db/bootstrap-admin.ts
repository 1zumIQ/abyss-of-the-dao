import { safeFailureCode } from '@daoyuan/cli/failure';
import { defineOperation, failed } from '@daoyuan/cli/operation';
import { dbBootstrapAdminContract } from '@daoyuan/ops-cli/contracts/db';

import { runWorkshopBootstrapAdmin } from '../../identity/bootstrap-admin';
import {
  checkWorkshopAdministratorTarget,
  WORKSHOP_FAILURE_CODE,
  workshopDatabaseEnvironment,
} from './environment';

export default defineOperation(dbBootstrapAdminContract, async ({ target, publisherId, apply }, context) => {
  const environment = await context.steps.run(
    'resolve-connection',
    async () => workshopDatabaseEnvironment(context, target, 'db:bootstrap-admin'),
  );
  await context.steps.run('check-read-write-target', () => checkWorkshopAdministratorTarget(target, environment));
  const result = await context.steps.run(apply ? 'apply-bootstrap' : 'plan-bootstrap', async () => {
    try {
      return await runWorkshopBootstrapAdmin({ apply, environment: target, targetPublisherId: publisherId }, environment);
    } catch (error) {
      throw failed(`Workshop administrator bootstrap failed: ${safeFailureCode(error, WORKSHOP_FAILURE_CODE, 'WORKSHOP_BOOTSTRAP_ADMIN_FAILED')}`);
    }
  });
  return { status: 'passed', data: { target, ...result } };
});
