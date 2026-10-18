import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import type * as NextEnv from '@next/env';
import { publisherIdSchema } from '@/modules/content/domain';
import { workshopRoleSchema, type WorkshopRole } from '@/modules/identity/domain';
import {
  createDrizzleWorkshopOperatorRoleGrantPersistence,
  createWorkshopOperatorRoleGrantService,
  type WorkshopOperatorRoleGrantOutcome,
} from '@/modules/identity/server';
import { withWorkshopDb } from '@/platform/database/server';

const { loadEnvConfig } = createRequire(import.meta.url)('@next/env') as typeof NextEnv;

const USAGE = 'Usage: pnpm db:grant-<moderator|admin> --environment <preview|production> --target <publisherId> [--apply]';

export type WorkshopRoleGrantCliEnvironment = 'preview' | 'production';

export type WorkshopRoleGrantCliOptions = Readonly<{
  apply: boolean;
  environment: WorkshopRoleGrantCliEnvironment;
  role: WorkshopRole;
  targetPublisherId: string;
}>;

function roleGrantEnvironment(value: string): WorkshopRoleGrantCliEnvironment | null {
  return value === 'preview' || value === 'production' ? value : null;
}

export function parseWorkshopRoleGrantCliArgs(
  args: readonly string[],
): WorkshopRoleGrantCliOptions {
  let apply = false;
  let environment: WorkshopRoleGrantCliEnvironment | undefined;
  let rawRole: string | undefined;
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
      const parsed = value ? roleGrantEnvironment(value) : null;
      if (environment || !parsed) throw new Error(USAGE);
      environment = parsed;
      index += 1;
      continue;
    }
    if (argument === '--role') {
      const value = args[index + 1];
      if (rawRole || !value) throw new Error(USAGE);
      rawRole = value;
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

  const role = workshopRoleSchema.safeParse(rawRole);
  const targetPublisherId = publisherIdSchema.safeParse(rawTargetPublisherId);
  if (!environment || !role.success || !targetPublisherId.success) {
    throw new Error(USAGE);
  }
  return Object.freeze({
    apply,
    environment,
    role: role.data,
    targetPublisherId: targetPublisherId.data,
  });
}

export function formatWorkshopRoleGrantOutcome(
  environment: WorkshopRoleGrantCliEnvironment,
  outcome: WorkshopOperatorRoleGrantOutcome,
): readonly string[] {
  const headline = outcome.mode === 'applied'
    ? 'Workshop operator role grant completed.'
    : outcome.mode === 'unchanged'
      ? 'Workshop operator role grant requires no change.'
      : 'Workshop operator role grant dry run.';
  return Object.freeze([
    headline,
    `Environment: ${environment}`,
    `Target: ${outcome.publisherId}`,
    `Role: ${outcome.role}`,
    `Status: ${outcome.status}`,
    `Resulting roles: ${outcome.roles.join(', ') || 'none'}`,
    `Security revision: ${outcome.securityRevision}`,
    `Mutation ID: ${outcome.mutationId ?? 'none'}`,
  ]);
}

export async function runWorkshopRoleGrant(
  options: WorkshopRoleGrantCliOptions,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<WorkshopOperatorRoleGrantOutcome> {
  const service = createWorkshopOperatorRoleGrantService(
    createDrizzleWorkshopOperatorRoleGrantPersistence(),
  );
  return withWorkshopDb(
    (database) => database.transaction((transaction) => service.grantRole(transaction, {
      apply: options.apply,
      role: options.role,
      targetPublisherId: options.targetPublisherId,
    })),
    { ...environment, VERCEL_ENV: options.environment },
  );
}

async function main(): Promise<void> {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production', console, true);
  try {
    const options = parseWorkshopRoleGrantCliArgs(process.argv.slice(2));
    const outcome = await runWorkshopRoleGrant(options);
    for (const line of formatWorkshopRoleGrantOutcome(options.environment, outcome)) {
      console.log(line);
    }
    if (outcome.mode === 'dry-run') {
      console.log('Dry run only. Re-run with --apply to grant this role.');
    }
  } catch (error) {
    const message = typeof error === 'object'
      && error !== null
      && 'code' in error
      && typeof error.code === 'string'
      ? error.code
      : error instanceof Error
        ? error.message
        : 'WORKSHOP_OPERATOR_ROLE_GRANT_FAILED';
    console.error(`Workshop operator role grant failed: ${message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
