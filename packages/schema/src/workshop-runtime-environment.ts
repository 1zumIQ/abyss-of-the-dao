import 'server-only';

import { parseHttpsOrLoopbackOrigin } from '@daoyuan/schema/origin';
import {
  runtimeEnvironmentSchema,
  type RuntimeEnvironment,
} from '@daoyuan/schema/runtime-environment';

export const WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE = 'DAOYUAN_ENVIRONMENT' as const;

export type WorkshopRuntimeEnvironmentVariable =
  typeof WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE;

const WORKSHOP_PUBLIC_SITE_ORIGIN_VARIABLE = 'PUBLIC_SITE_ORIGIN' as const;

class WorkshopRuntimeEnvironmentError extends Error {
  readonly code = 'WORKSHOP_RUNTIME_ENVIRONMENT_INVALID';
  readonly variableName: WorkshopRuntimeEnvironmentVariable =
    WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE;

  constructor(options?: ErrorOptions) {
    super('Workshop runtime environment is invalid', options);
    this.name = 'WorkshopRuntimeEnvironmentError';
  }
}

/** Where deployed Workshop data and trust live; local development uses Preview's. */
export type WorkshopDeploymentEnvironment = Exclude<RuntimeEnvironment, 'development'>;

/** Workshop is off unless the flag is exactly `true`; checked before authentication or provider work. */
export function isWorkshopZoneEnabled(
  environment: Readonly<Record<string, string | undefined>> | Readonly<{ DAOYUAN_WORKSHOP_ZONE_ENABLED?: string }>,
): boolean {
  return environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true';
}

function deploymentEnvironment(
  runtimeEnvironment: RuntimeEnvironment,
): WorkshopDeploymentEnvironment {
  return runtimeEnvironment === 'production'
    ? 'production'
    : 'preview';
}

export function readWorkshopRuntimeEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): RuntimeEnvironment | null {
  const value = environment[WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE];
  return value === undefined || value === ''
    ? null
    : resolveWorkshopRuntimeEnvironment(environment);
}

export function resolveWorkshopRuntimeEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): RuntimeEnvironment {
  const parsed = runtimeEnvironmentSchema.safeParse(
    environment[WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE],
  );
  if (!parsed.success) {
    throw new WorkshopRuntimeEnvironmentError({ cause: parsed.error });
  }
  return parsed.data;
}

/**
 * Maps local development to Preview data isolation. An absent provider value
 * retains the historical local Preview default; an invalid value fails closed.
 */
export function resolveWorkshopDeploymentEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopDeploymentEnvironment {
  return environment[WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE] === undefined
    ? 'preview'
    : deploymentEnvironment(resolveWorkshopRuntimeEnvironment(environment));
}

/** Storage and trust isolation that must not default an absent provider value. */
export function requireWorkshopDeploymentEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopDeploymentEnvironment {
  return deploymentEnvironment(resolveWorkshopRuntimeEnvironment(environment));
}

export function resolveWorkshopPublicSiteOrigin(
  environment: Readonly<Record<string, string | undefined>>,
): string | null {
  return parseHttpsOrLoopbackOrigin(environment[WORKSHOP_PUBLIC_SITE_ORIGIN_VARIABLE])?.origin ?? null;
}
