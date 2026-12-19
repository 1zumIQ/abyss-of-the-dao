import { safeFailureCode } from '@daoyuan/cli/failure';
import { failed } from '@daoyuan/cli/operation';
import type { IdentityProvision, ProvisionContext } from '@daoyuan/app-manifest/provisions';

import {
  createDrizzleAdminBootstrapPersistence,
  createWorkshopAdminBootstrapService,
  createWorkshopOperatorRoleGrantService,
} from '@daoyuan/workshop-governance/identity/server';
import { createDrizzleOperatorRoleGrantPersistence } from '@daoyuan/workshop-governance/identity/server/publisher-administration/drizzle-persistence';
import { withWorkshopDb } from '@/platform/database';
import { WORKSHOP_FAILURE_CODE, workshopDatabaseEnvironment } from '../database/provision';
import { assertWorkshopAdministratorTarget } from '../environment/workshop-command-environment';

/** Operator role grants against the Workshop database, for `db bootstrap-admin|grant-role`. */
export const workshopIdentity = {
  environment: (target, purpose, context) => workshopDatabaseEnvironment(target, `db:${purpose}`, context),
  async checkTarget(target, environment) {
    try {
      await assertWorkshopAdministratorTarget(target, environment);
    } catch (error) {
      throw failed(`Workshop ${target} administrator target check failed: ${
        safeFailureCode(error, WORKSHOP_FAILURE_CODE, 'WORKSHOP_ADMIN_TARGET_CHECK_FAILED')}`);
    }
  },
  async bootstrapAdmin({ target, publisherId, apply }, environment) {
    try {
      const selected = { ...environment, DAOYUAN_ENVIRONMENT: target };
      const service = createWorkshopAdminBootstrapService(
        createDrizzleAdminBootstrapPersistence((operation) => withWorkshopDb(operation, selected)),
      );
      const input = { targetPublisherId: publisherId };
      const result = apply ? await service.bootstrapAdmin(input) : await service.inspectBootstrapAdmin(input);
      return Object.freeze({ applied: apply, ...result });
    } catch (error) {
      throw failed(`Workshop administrator bootstrap failed: ${safeFailureCode(error, WORKSHOP_FAILURE_CODE, 'WORKSHOP_BOOTSTRAP_ADMIN_FAILED')}`);
    }
  },
  async grantRole({ target, publisherId, role, apply }, environment) {
    try {
      const service = createWorkshopOperatorRoleGrantService(createDrizzleOperatorRoleGrantPersistence());
      return await withWorkshopDb(
        (database) => database.transaction((transaction) => service.grantRole(transaction, {
          targetPublisherId: publisherId,
          role,
          apply,
        })),
        { ...environment, DAOYUAN_ENVIRONMENT: target },
      );
    } catch (error) {
      throw failed(`Workshop operator role grant failed: ${safeFailureCode(error, WORKSHOP_FAILURE_CODE, 'WORKSHOP_OPERATOR_ROLE_GRANT_FAILED')}`);
    }
  },
} satisfies IdentityProvision<ProvisionContext['environment']>;
