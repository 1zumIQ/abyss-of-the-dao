import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import type * as NextEnv from '@next/env';
import { publisherIdSchema } from '@/modules/content/domain';
import {
  createDrizzleWorkshopAdminBootstrapPersistence,
  createWorkshopAdminBootstrapService,
} from '@/modules/identity/server';
import {
  withWorkshopDb,
  type WorkshopDatabaseExecutor,
} from '@/platform/database/server';
import { z } from 'zod';

const { loadEnvConfig } = createRequire(import.meta.url)('@next/env') as typeof NextEnv;

export const WORKSHOP_BOOTSTRAP_ADMIN_ENVIRONMENT_VARIABLE =
  'DAOYUAN_WORKSHOP_BOOTSTRAP_ADMIN_PUBLISHER_ID' as const;

const bootstrapAdminConfigSchema = z.strictObject({
  targetPublisherId: publisherIdSchema,
});

export type WorkshopBootstrapAdminConfig = z.infer<typeof bootstrapAdminConfigSchema>;

const USAGE = 'Usage: pnpm db:bootstrap-admin --environment <preview|production> --target <publisherId> [--apply]';

export type WorkshopBootstrapAdminCliOptions = Readonly<{
  apply: boolean;
  environment: 'preview' | 'production';
  targetPublisherId: string;
}>;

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

export function parseWorkshopBootstrapAdminCliArgs(
  args: readonly string[],
): WorkshopBootstrapAdminCliOptions {
  let apply = false;
  let environment: 'preview' | 'production' | undefined;
  let rawTargetPublisherId: string | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--apply') {
      if (apply) throw new Error(USAGE);
      apply = true;
      continue;
    }
    if (argument === '--environment') {
      const value = args[index + 1];
      if (
        environment
        || (value !== 'preview' && value !== 'production')
      ) throw new Error(USAGE);
      environment = value;
      index += 1;
      continue;
    }
    if (argument === '--target') {
      const value = args[index + 1];
      if (rawTargetPublisherId || !value) throw new Error(USAGE);
      rawTargetPublisherId = value;
      index += 1;
      continue;
    }
    throw new Error(USAGE);
  }

  const targetPublisherId = publisherIdSchema.safeParse(rawTargetPublisherId);
  if (!environment || !targetPublisherId.success) throw new Error(USAGE);
  return Object.freeze({
    apply,
    environment,
    targetPublisherId: targetPublisherId.data,
  });
}

function createBootstrapService(
  environment: Readonly<Record<string, string | undefined>>,
) {
  const execute: WorkshopDatabaseExecutor = (operation) => withWorkshopDb(
    operation,
    environment,
  );
  return createWorkshopAdminBootstrapService(
    createDrizzleWorkshopAdminBootstrapPersistence(execute),
  );
}

export async function bootstrapWorkshopAdmin(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const config = readWorkshopBootstrapAdminConfig(environment);
  return createBootstrapService(environment).bootstrapAdmin(config);
}

export async function runWorkshopBootstrapAdminCli(
  options: WorkshopBootstrapAdminCliOptions,
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const selectedEnvironment = {
    ...environment,
    VERCEL_ENV: options.environment,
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

async function main(): Promise<void> {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production', console, true);
  try {
    const args = process.argv.slice(2);
    if (args.length === 0) {
      await bootstrapWorkshopAdmin(process.env);
      console.log('Workshop administrator bootstrap completed.');
      return;
    }
    const options = parseWorkshopBootstrapAdminCliArgs(args);
    const result = await runWorkshopBootstrapAdminCli(options);
    console.log(options.apply
      ? 'Workshop administrator bootstrap completed.'
      : 'Workshop administrator bootstrap dry run.');
    console.log(`Environment: ${options.environment}`);
    console.log(`Target: ${options.targetPublisherId}`);
    console.log(`Target profile: ${result.targetProfileId}`);
    if ('roleGrantId' in result) console.log(`Role grant ID: ${result.roleGrantId}`);
    if (!options.apply) {
      console.log('Dry run only. Re-run with --apply to bootstrap this administrator.');
    }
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
