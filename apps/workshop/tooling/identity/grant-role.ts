import type { WorkshopRole } from '@daoyuan/workshop-governance/identity/domain';
import {
  createWorkshopOperatorRoleGrantService,
  type WorkshopOperatorRoleGrantOutcome,
} from '@daoyuan/workshop-governance/identity/server';
import {
  createDrizzleOperatorRoleGrantPersistence,
} from '@daoyuan/workshop-governance/identity/server/publisher-administration/drizzle-persistence';
import { withWorkshopDb } from '@/platform/database';

type WorkshopRoleGrantOptions = Readonly<{
  apply: boolean;
  environment: 'preview' | 'production';
  role: WorkshopRole;
  targetPublisherId: string;
}>;

/** Plans, or with `apply` grants, one role; it returns the outcome and prints nothing. */
export async function runWorkshopRoleGrant(
  options: WorkshopRoleGrantOptions,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<WorkshopOperatorRoleGrantOutcome> {
  const service = createWorkshopOperatorRoleGrantService(
    createDrizzleOperatorRoleGrantPersistence(),
  );
  return withWorkshopDb(
    (database) => database.transaction((transaction) => service.grantRole(transaction, {
      apply: options.apply,
      role: options.role,
      targetPublisherId: options.targetPublisherId,
    })),
    { ...environment, DAOYUAN_ENVIRONMENT: options.environment },
  );
}
