import * as z from 'zod';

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

/** The deployment identity both Apps set explicitly; an absent or unknown one is null, never a default. */
export function resolveRuntimeEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): RuntimeEnvironmentResolution {
  const parsed = runtimeEnvironmentSchema.safeParse(env.DAOYUAN_ENVIRONMENT);
  return parsed.success
    ? { environment: parsed.data, invalidVariables: [] }
    : { environment: null, invalidVariables: ['DAOYUAN_ENVIRONMENT'] };
}
