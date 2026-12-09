import 'server-only';

import {
  dymodTrustDomainSchema,
  type DymodTrustDomain,
} from '@daoyuan/domain/dymod/key-registry';
import { WorkshopDymodKeyConfigurationError } from '@daoyuan/domain/dymod/signing';
import {
  WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
  resolveWorkshopDeploymentEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';

export const WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES = Object.freeze({
  signingKeyring: 'DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING',
  trustedPublicKeyRegistry: 'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
} as const);

export function resolveDymodTrustDomain(
  environment: Readonly<Record<string, string | undefined>>,
): DymodTrustDomain {
  let trustDomain: DymodTrustDomain;
  try {
    trustDomain = resolveWorkshopDeploymentEnvironment(environment);
  } catch (error) {
    throw new WorkshopDymodKeyConfigurationError(
      'preview',
      WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
      { cause: error },
    );
  }
  return dymodTrustDomainSchema.parse(trustDomain);
}
