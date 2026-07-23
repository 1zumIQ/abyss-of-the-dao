import {
  authEnvironmentSchema,
  type AuthEnvironment,
  type ConfigSchemaResult,
} from './session';

export type AuthOriginRuntimeConfig = Readonly<{
  authOrigin: string;
}>;

export type AuthOriginRuntimeEnvVariable =
  | 'VERCEL_ENV'
  | 'DAOYUAN_AUTH_ORIGIN';

function parseAuthOrigin(
  value: string | undefined,
  environment: AuthEnvironment | null,
): string | null {
  if (!value || value.trim() !== value) return null;
  try {
    const url = new URL(value);
    if (
      url.origin !== value
      || url.username
      || url.password
      || url.pathname !== '/'
      || url.search
      || url.hash
    ) return null;
    if (url.protocol === 'https:') return url.origin;
    const isLoopback = url.hostname === '127.0.0.1'
      || url.hostname === 'localhost'
      || url.hostname === '[::1]';
    return environment === 'development' && url.protocol === 'http:' && isLoopback
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

export function parseAuthOriginRuntimeConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<AuthOriginRuntimeConfig, AuthOriginRuntimeEnvVariable> {
  const invalidVariables: AuthOriginRuntimeEnvVariable[] = [];
  const environment = authEnvironmentSchema.safeParse(env.VERCEL_ENV);
  const authOrigin = parseAuthOrigin(
    env.DAOYUAN_AUTH_ORIGIN,
    environment.success ? environment.data : null,
  );

  if (!environment.success) invalidVariables.push('VERCEL_ENV');
  if (!authOrigin) invalidVariables.push('DAOYUAN_AUTH_ORIGIN');
  if (!authOrigin || invalidVariables.length > 0) {
    return { config: null, invalidVariables };
  }
  return {
    config: { authOrigin },
    invalidVariables,
  };
}
