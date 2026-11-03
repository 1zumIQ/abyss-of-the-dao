import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import {
  assertNoFlagEquals,
  assertNoRepeatedFlags,
  parseCliOptions,
} from '@daoyuan/cli/parse';
import type * as NextEnv from '@next/env';
import { publisherIdSchema } from '@daoyuan/domain/mod-content';
import {
  createDrizzleAdminBootstrapPersistence,
  createWorkshopAdminBootstrapService,
} from '@daoyuan/workshop-governance/identity/server';
import { withWorkshopDb } from '@/platform/database';
import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import { z } from 'zod';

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

  constructor(options?: ErrorOptions) {
    super('Workshop administrator bootstrap configuration is invalid', options);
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
  assertNoFlagEquals(args, USAGE);
  assertNoRepeatedFlags(args, USAGE);
  const options = parseCliOptions({
    name: 'db:bootstrap-admin',
    args,
    options: [
      '--apply',
      '--environment <environment>',
      '--target <targetPublisherId>',
    ],
    unknownError: USAGE,
    missingValueError: USAGE,
  });
  const environment = options.environment === 'preview'
    || options.environment === 'production'
    ? options.environment
    : undefined;
  const targetPublisherId = typeof options.target === 'string'
    ? publisherIdSchema.safeParse(options.target)
    : undefined;
  if (!environment || !targetPublisherId?.success) {
    throw new Error(USAGE);
  }
  return Object.freeze({
    apply: options.apply === true,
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
    createDrizzleAdminBootstrapPersistence(execute),
  );
}

/** The legacy environment-only bootstrap, configured by DAOYUAN_WORKSHOP_BOOTSTRAP_ADMIN_PUBLISHER_ID. */
export async function bootstrapWorkshopAdmin(
  environment: Readonly<Record<string, string | undefined>>,
) {
  const config = readWorkshopBootstrapAdminConfig(environment);
  return createBootstrapService(environment).bootstrapAdmin(config);
}

/** Inspects, or with `apply` bootstraps, one administrator; it returns the outcome and prints nothing. */
export async function runWorkshopBootstrapAdmin(
  options: WorkshopBootstrapAdminCliOptions,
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

async function main(): Promise<void> {
  const { loadEnvConfig } = createRequire(import.meta.url)('@next/env') as typeof NextEnv;
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production', console, true);
  try {
    const args = process.argv.slice(2);
    if (args.length === 0) {
      await bootstrapWorkshopAdmin(process.env);
      console.log('Workshop administrator bootstrap completed.');
      return;
    }
    const options = parseWorkshopBootstrapAdminCliArgs(args);
    const result = await runWorkshopBootstrapAdmin(options, process.env);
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
