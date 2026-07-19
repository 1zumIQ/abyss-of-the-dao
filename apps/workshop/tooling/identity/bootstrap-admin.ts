import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import type * as NextEnv from '@next/env';
import { publisherIdSchema } from '@/modules/content/domain';
import {
  createDrizzleWorkshopAdminBootstrapPersistence,
  createWorkshopAdminBootstrapService,
} from '@/modules/identity/server';
import { z } from 'zod';

const { loadEnvConfig } = createRequire(import.meta.url)('@next/env') as typeof NextEnv;

export const WORKSHOP_BOOTSTRAP_ADMIN_ENVIRONMENT_VARIABLE =
  'DAOYUAN_WORKSHOP_BOOTSTRAP_ADMIN_PUBLISHER_ID' as const;

const bootstrapAdminConfigSchema = z.strictObject({
  targetPublisherId: publisherIdSchema,
});

export type WorkshopBootstrapAdminConfig = z.infer<typeof bootstrapAdminConfigSchema>;

export class WorkshopBootstrapAdminConfigurationError extends Error {
  readonly code = 'WORKSHOP_BOOTSTRAP_ADMIN_CONFIGURATION_INVALID';

  constructor() {
    super('Workshop administrator bootstrap configuration is invalid');
    this.name = 'WorkshopBootstrapAdminConfigurationError';
  }
}

export function readWorkshopBootstrapAdminConfig(
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopBootstrapAdminConfig {
  const parsed = bootstrapAdminConfigSchema.safeParse({
    targetPublisherId: environment[WORKSHOP_BOOTSTRAP_ADMIN_ENVIRONMENT_VARIABLE],
  });
  if (!parsed.success) throw new WorkshopBootstrapAdminConfigurationError();
  return Object.freeze(parsed.data);
}

export async function bootstrapWorkshopAdmin(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const config = readWorkshopBootstrapAdminConfig(environment);
  const service = createWorkshopAdminBootstrapService(
    createDrizzleWorkshopAdminBootstrapPersistence(),
  );
  return service.bootstrapAdmin(config);
}

async function main(): Promise<void> {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production', console, true);
  try {
    await bootstrapWorkshopAdmin(process.env);
    console.log('Workshop administrator bootstrap completed.');
  } catch (error) {
    const code = typeof error === 'object'
      && error !== null
      && 'code' in error
      && typeof error.code === 'string'
      ? error.code
      : 'WORKSHOP_BOOTSTRAP_ADMIN_FAILED';
    console.error(`Workshop administrator bootstrap failed: ${code}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
