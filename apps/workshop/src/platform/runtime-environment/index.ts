import 'server-only';

import {
  runtimeEnvironmentSchema,
  type RuntimeEnvironment,
} from '@daoyuan/schema/runtime-environment';

export type WorkshopRuntimeEnvironmentVariable =
  | 'DAOYUAN_ENVIRONMENT'
  | 'VERCEL_ENV';

const WORKSHOP_PUBLIC_SITE_ORIGIN_VARIABLE = 'PUBLIC_SITE_ORIGIN' as const;

export class WorkshopRuntimeEnvironmentError extends Error {
  readonly code = 'WORKSHOP_RUNTIME_ENVIRONMENT_INVALID';

  constructor(readonly variableName: WorkshopRuntimeEnvironmentVariable) {
    super('Workshop runtime environment is invalid');
    this.name = 'WorkshopRuntimeEnvironmentError';
  }
}

function parseWorkshopRuntimeEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
  variableName: WorkshopRuntimeEnvironmentVariable,
): RuntimeEnvironment {
  const parsed = runtimeEnvironmentSchema.safeParse(environment[variableName]);
  if (!parsed.success) {
    throw new WorkshopRuntimeEnvironmentError(variableName);
  }
  return parsed.data;
}

export function readWorkshopRuntimeEnvironmentVariable(
  environment: Readonly<Record<string, string | undefined>>,
  variableName: WorkshopRuntimeEnvironmentVariable,
): RuntimeEnvironment | null {
  const value = environment[variableName];
  return value === undefined || value === ''
    ? null
    : parseWorkshopRuntimeEnvironment(environment, variableName);
}

export function requireWorkshopRuntimeEnvironmentVariable(
  environment: Readonly<Record<string, string | undefined>>,
  variableName: WorkshopRuntimeEnvironmentVariable,
): RuntimeEnvironment {
  return parseWorkshopRuntimeEnvironment(environment, variableName);
}

/**
 * Maps local development to Preview data isolation. An absent provider value
 * retains the historical local Preview default; an invalid value fails closed.
 */
export function resolveWorkshopDeploymentEnvironmentVariable(
  environment: Readonly<Record<string, string | undefined>>,
  variableName: WorkshopRuntimeEnvironmentVariable,
): 'preview' | 'production' {
  const value = environment[variableName] === undefined
    ? 'development'
    : parseWorkshopRuntimeEnvironment(environment, variableName);
  return value === 'production'
    ? 'production'
    : 'preview';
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
