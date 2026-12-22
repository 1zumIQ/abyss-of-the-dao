import 'server-only';

import type { DymodTrustDomain } from '@daoyuan/domain/dymod/key-registry';
import { WorkshopDymodKeyConfigurationError } from '@daoyuan/domain/dymod/signing';
import {
  WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
  requireWorkshopDeploymentEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';

export const WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES = Object.freeze({
  signingKeyring: 'DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING',
  trustedPublicKeyRegistry: 'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
} as const);

/** The deployment whose keys this process trusts; an absent environment is refused like an invalid one. */
export function resolveDymodTrustDomain(
  environment: Readonly<Record<string, string | undefined>>,
): DymodTrustDomain {
  try {
    return requireWorkshopDeploymentEnvironment(environment);
  } catch (error) {
    throw new WorkshopDymodKeyConfigurationError(
      'preview',
      WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
      { cause: error },
    );
  }
}
