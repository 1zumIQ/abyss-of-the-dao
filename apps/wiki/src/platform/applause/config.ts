import 'server-only';

import type { ApplauseEnvironment } from '@daoyuan/applause/application';
import { resolveRuntimeEnvironment } from '@daoyuan/schema/runtime-environment';

// Community readiness also checks configuration for authenticated applause.
export { readConsumerSubjectRuntimeConfig as readApplauseRuntimeConfig } from '@/platform/auth/server/config';

export class ApplauseConfigError extends Error {
  /** Names of the missing or malformed variables; values are never kept. */
  constructor(readonly invalidVariables: readonly string[], options?: ErrorOptions) {
    super('Applause runtime is unavailable', options);
    this.name = 'ApplauseConfigError';
  }
}

export function readApplauseRankingEnvironment(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ApplauseEnvironment {
  const { environment, invalidVariables } = resolveRuntimeEnvironment(env);
  if (!environment) throw new ApplauseConfigError(invalidVariables);
  return environment;
}
