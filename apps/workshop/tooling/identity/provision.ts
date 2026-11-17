import { safeFailureCode } from '@daoyuan/cli/failure';
import { failed } from '@daoyuan/cli/operation';
import type { IdentityProvision } from '@daoyuan/app-manifest/provisions';

import { WORKSHOP_FAILURE_CODE, workshopDatabaseEnvironment } from '../database/provision';
import { assertWorkshopAdministratorTarget } from '../environment/workshop-command-environment';
import { runWorkshopBootstrapAdmin } from './bootstrap-admin';
import { runWorkshopRoleGrant } from './grant-role';

/** Operator role grants against the Workshop database, for `db bootstrap-admin|grant-role`. */
export const workshopIdentity = {
  environment: (target, purpose, context) => workshopDatabaseEnvironment(target, `db:${purpose}`, context),
  async checkTarget(target, environment) {
    try {
      await assertWorkshopAdministratorTarget(target, environment as NodeJS.ProcessEnv);
    } catch (error) {
      throw failed(`Workshop ${target} administrator target check failed: ${
        safeFailureCode(error, WORKSHOP_FAILURE_CODE, 'WORKSHOP_ADMIN_TARGET_CHECK_FAILED')}`);
    }
  },
  async bootstrapAdmin({ target, publisherId, apply }, environment) {
    try {
      return await runWorkshopBootstrapAdmin({ apply, environment: target, targetPublisherId: publisherId }, environment as NodeJS.ProcessEnv);
    } catch (error) {
      throw failed(`Workshop administrator bootstrap failed: ${safeFailureCode(error, WORKSHOP_FAILURE_CODE, 'WORKSHOP_BOOTSTRAP_ADMIN_FAILED')}`);
    }
  },
  async grantRole({ target, publisherId, role, apply }, environment) {
    try {
      return await runWorkshopRoleGrant({ apply, environment: target, role, targetPublisherId: publisherId }, environment as NodeJS.ProcessEnv);
    } catch (error) {
      throw failed(`Workshop operator role grant failed: ${safeFailureCode(error, WORKSHOP_FAILURE_CODE, 'WORKSHOP_OPERATOR_ROLE_GRANT_FAILED')}`);
    }
  },
} satisfies IdentityProvision;
