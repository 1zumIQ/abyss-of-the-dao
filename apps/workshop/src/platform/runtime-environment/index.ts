import 'server-only';

import {
  runtimeEnvironmentSchema,
  type RuntimeEnvironment,
} from '@daoyuan/schema/runtime-environment';

export type WorkshopRuntimeEnvironmentVariable =
  | 'DAOYUAN_ENVIRONMENT'
  | 'VERCEL_ENV';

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
