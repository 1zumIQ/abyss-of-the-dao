import 'server-only';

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

function deploymentEnvironment(
  runtimeEnvironment: RuntimeEnvironment,
): 'preview' | 'production' {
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
    throw new WorkshopRuntimeEnvironmentError();
  }
  return parsed.data;
}

/**
 * Maps local development to Preview data isolation. An absent provider value
 * retains the historical local Preview default; an invalid value fails closed.
 */
export function resolveWorkshopDeploymentEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): 'preview' | 'production' {
  return environment[WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE] === undefined
    ? 'preview'
    : deploymentEnvironment(resolveWorkshopRuntimeEnvironment(environment));
}

/** Storage and trust isolation that must not default an absent provider value. */
export function requireWorkshopDeploymentEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): 'preview' | 'production' {
  return deploymentEnvironment(resolveWorkshopRuntimeEnvironment(environment));
}

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

export function resolveWorkshopPublicSiteOrigin(
  environment: Readonly<Record<string, string | undefined>>,
): string | null {
  const rawOrigin = environment[WORKSHOP_PUBLIC_SITE_ORIGIN_VARIABLE];
  if (!rawOrigin || rawOrigin !== rawOrigin.trim()) return null;

  try {
    const parsed = new URL(rawOrigin);
    if (
      parsed.origin !== rawOrigin
      || parsed.username !== ''
      || parsed.password !== ''
      || (
        parsed.protocol !== 'https:'
        && !(parsed.protocol === 'http:' && isLoopback(parsed.hostname))
      )
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}
