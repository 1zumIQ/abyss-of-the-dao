import 'server-only';

import {
  dymodTrustDomainSchema,
  type DymodTrustDomain,
} from '@daoyuan/domain/dymod/key-registry';
import {
  WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
  resolveWorkshopDeploymentEnvironment,
} from '#workshop/provider/runtime-environment';
import type {
  WorkshopRuntimeEnvironmentVariable,
} from '@daoyuan/schema/workshop-runtime-environment';

export const WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES = Object.freeze({
  signingKeyring: 'DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING',
  trustedPublicKeyRegistry: 'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
} as const);

type WorkshopDymodKeyEnvironmentVariable =
  | WorkshopRuntimeEnvironmentVariable
  | typeof WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES[
    keyof typeof WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES
  ];

export class WorkshopDymodKeyConfigurationError extends Error {
  readonly code = 'WORKSHOP_DYMOD_KEY_CONFIGURATION_INVALID';

  constructor(
    readonly trustDomain: DymodTrustDomain,
    readonly variableName: WorkshopDymodKeyEnvironmentVariable,
    options?: ErrorOptions,
  ) {
    super(`Workshop ${trustDomain} .dymod key configuration is invalid`, options);
    this.name = 'WorkshopDymodKeyConfigurationError';
  }
}

export function resolveDymodTrustDomain(
  environment: Readonly<Record<string, string | undefined>>,
): DymodTrustDomain {
  let trustDomain: DymodTrustDomain;
  try {
    trustDomain = resolveWorkshopDeploymentEnvironment(environment);
  } catch {
    throw new WorkshopDymodKeyConfigurationError(
      'preview',
      WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
    );
  }
  return dymodTrustDomainSchema.parse(trustDomain);
}
