import 'server-only';

import {
  readWorkshopRuntimeEnvironmentVariable,
  requireWorkshopRuntimeEnvironmentVariable,
  resolveWorkshopDeploymentEnvironmentVariable,
} from '@/platform/runtime-environment';

export const WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE =
  'DAOYUAN_ENVIRONMENT' as const;

export function readWorkshopRuntimeEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  return readWorkshopRuntimeEnvironmentVariable(
    environment,
    WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
  );
}

export function resolveWorkshopRuntimeEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  return requireWorkshopRuntimeEnvironmentVariable(
    environment,
    WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
  );
}

export function resolveWorkshopDeploymentEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  return resolveWorkshopDeploymentEnvironmentVariable(
    environment,
    WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
  );
}
