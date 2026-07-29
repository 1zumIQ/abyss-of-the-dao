import { z } from 'zod';

export const runtimeEnvironmentSchema = z.enum([
  'production',
  'preview',
  'development',
]);

export type RuntimeEnvironment = z.infer<typeof runtimeEnvironmentSchema>;

export type RuntimeEnvironmentVariable =
  | 'DAOYUAN_ENVIRONMENT'
  | 'VERCEL_ENV';

export type RuntimeEnvironmentResolution = Readonly<{
  environment: RuntimeEnvironment | null;
  invalidVariables: readonly RuntimeEnvironmentVariable[];
}>;

/**
 * Resolve the provider-neutral environment identity while retaining Vercel as
 * a compatibility adapter for delivery units that have not migrated yet.
 */
export function resolveRuntimeEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): RuntimeEnvironmentResolution {
  const daoyuanValue = env.DAOYUAN_ENVIRONMENT;
  const vercelValue = env.VERCEL_ENV;
  const daoyuan = runtimeEnvironmentSchema.safeParse(daoyuanValue);
  const vercel = runtimeEnvironmentSchema.safeParse(vercelValue);

  if (daoyuanValue !== undefined) {
    if (!daoyuan.success) {
      return {
        environment: null,
        invalidVariables: ['DAOYUAN_ENVIRONMENT'],
      };
    }
    if (vercelValue !== undefined && (!vercel.success || vercel.data !== daoyuan.data)) {
      return {
        environment: null,
        invalidVariables: ['DAOYUAN_ENVIRONMENT', 'VERCEL_ENV'],
      };
    }
    return {
      environment: daoyuan.data,
      invalidVariables: [],
    };
  }

  if (vercel.success) {
    return {
      environment: vercel.data,
      invalidVariables: [],
    };
  }

  return {
    environment: null,
    invalidVariables: ['DAOYUAN_ENVIRONMENT'],
  };
}
