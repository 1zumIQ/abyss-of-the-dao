import {
  createDrizzleAdminBootstrapPersistence,
  createWorkshopAdminBootstrapService,
} from '@daoyuan/workshop-governance/identity/server';
import { withWorkshopDb } from '@/platform/database';
import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';

type WorkshopBootstrapAdminOptions = Readonly<{
  apply: boolean;
  environment: 'preview' | 'production';
  targetPublisherId: string;
}>;

function createBootstrapService(
  environment: Readonly<Record<string, string | undefined>>,
) {
  const execute: WorkshopDatabaseExecutor = (operation) => withWorkshopDb(
    operation,
    environment,
  );
  return createWorkshopAdminBootstrapService(
    createDrizzleAdminBootstrapPersistence(execute),
  );
}

/** Inspects, or with `apply` bootstraps, one administrator; it returns the outcome and prints nothing. */
export async function runWorkshopBootstrapAdmin(
  options: WorkshopBootstrapAdminOptions,
  environment: Readonly<Record<string, string | undefined>>,
) {
  const selectedEnvironment = {
    ...environment,
    DAOYUAN_ENVIRONMENT: options.environment,
  };
  const service = createBootstrapService(selectedEnvironment);
  const input = { targetPublisherId: options.targetPublisherId };
  if (options.apply) {
    const result = await service.bootstrapAdmin(input);
    return Object.freeze({ applied: true as const, ...result });
  }
  const result = await service.inspectBootstrapAdmin(input);
  return Object.freeze({ applied: false as const, ...result });
}
