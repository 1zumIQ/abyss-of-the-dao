import 'server-only';

import { z } from 'zod';

import {
  dymodTrustDomainSchema,
  type DymodTrustDomain,
} from '@/modules/dymod/domain';

export const WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES = Object.freeze({
  signingKeyring: 'DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING',
  trustedPublicKeyRegistry: 'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
} as const);

export type WorkshopDymodKeyEnvironmentVariable =
  | 'VERCEL_ENV'
  | typeof WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES[
    keyof typeof WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES
  ];

const vercelEnvironmentSchema = z.enum([
  'production',
  'preview',
  'development',
]).optional();

export class WorkshopDymodKeyConfigurationError extends Error {
  readonly code = 'WORKSHOP_DYMOD_KEY_CONFIGURATION_INVALID';

  constructor(
    readonly trustDomain: DymodTrustDomain,
    readonly variableName: WorkshopDymodKeyEnvironmentVariable,
  ) {
    super(`Workshop ${trustDomain} .dymod key configuration is invalid`);
    this.name = 'WorkshopDymodKeyConfigurationError';
  }
}

export function resolveDymodTrustDomain(
  environment: Readonly<Record<string, string | undefined>>,
): DymodTrustDomain {
  const parsed = vercelEnvironmentSchema.safeParse(environment.VERCEL_ENV);
  const trustDomain = parsed.success && parsed.data === 'production'
    ? 'production'
    : 'preview';
  if (!parsed.success) {
    throw new WorkshopDymodKeyConfigurationError(trustDomain, 'VERCEL_ENV');
  }
  return dymodTrustDomainSchema.parse(trustDomain);
}
