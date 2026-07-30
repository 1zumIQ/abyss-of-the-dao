import 'server-only';

import { z } from 'zod';

export const runtimeEnvironmentSchema = z.enum([
  'production',
  'preview',
  'development',
]);

export type RuntimeEnvironment = z.infer<typeof runtimeEnvironmentSchema>;
export type RuntimeEnvironmentVariable = 'DAOYUAN_ENVIRONMENT';
export type RuntimeEnvironmentResolution = Readonly<{
  environment: RuntimeEnvironment | null;
  invalidVariables: readonly RuntimeEnvironmentVariable[];
}>;

/**
 * Cloudflare build adapter for shared packages that still consume the
 * repository-level runtime-environment contract directly.
 */
export function resolveRuntimeEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
): RuntimeEnvironmentResolution {
  const parsed = runtimeEnvironmentSchema.safeParse(
    environment.DAOYUAN_ENVIRONMENT,
  );
  return parsed.success
    ? { environment: parsed.data, invalidVariables: [] }
    : { environment: null, invalidVariables: ['DAOYUAN_ENVIRONMENT'] };
}
