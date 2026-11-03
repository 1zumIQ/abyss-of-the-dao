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
import { workshopRoleSchema, type WorkshopRole } from '@daoyuan/workshop-governance/identity/domain';
import {
  createDrizzleOperatorRoleGrantPersistence,
  createWorkshopOperatorRoleGrantService,
  type WorkshopOperatorRoleGrantOutcome,
} from '@daoyuan/workshop-governance/identity/server';
import { withWorkshopDb } from '@/platform/database';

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
  assertNoFlagEquals(args, USAGE);
  assertNoRepeatedFlags(args, USAGE);
  const options = parseCliOptions({
    name: 'db:grant-role',
    args,
    options: [
      '--apply',
      '--environment <environment>',
      '--role <role>',
      '--target <targetPublisherId>',
    ],
    unknownError: USAGE,
    missingValueError: USAGE,
  });
  const environment = typeof options.environment === 'string'
    ? roleGrantEnvironment(options.environment)
    : null;
  const role = typeof options.role === 'string'
    ? workshopRoleSchema.safeParse(options.role)
    : undefined;
  const targetPublisherId = typeof options.target === 'string'
    ? publisherIdSchema.safeParse(options.target)
    : undefined;
  if (
    !environment
    || !role?.success
    || !targetPublisherId?.success
  ) {
    throw new Error(USAGE);
  }
  return Object.freeze({
    apply: options.apply === true,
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

/** Plans, or with `apply` grants, one role; it returns the outcome and prints nothing. */
export async function runWorkshopRoleGrant(
  options: WorkshopRoleGrantCliOptions,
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

async function main(): Promise<void> {
  const { loadEnvConfig } = createRequire(import.meta.url)('@next/env') as typeof NextEnv;
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production', console, true);
  try {
    const options = parseWorkshopRoleGrantCliArgs(process.argv.slice(2));
    const outcome = await runWorkshopRoleGrant(options, process.env);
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
