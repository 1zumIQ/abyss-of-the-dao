import { decodeCanonicalBase64 } from '@daoyuan/schema/base64';
import {
  resolveRuntimeEnvironment,
  runtimeEnvironmentSchema,
  type RuntimeEnvironment,
  type RuntimeEnvironmentVariable,
} from '@daoyuan/schema/runtime-environment';

export const authEnvironmentSchema = runtimeEnvironmentSchema;

export type AuthEnvironment = RuntimeEnvironment;

export type ConfigSchemaResult<TConfig, TVariable extends string> = Readonly<{
  config: TConfig | null;
  invalidVariables: readonly TVariable[];
}>;

export type AuthSessionRuntimeConfig = Readonly<{
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
  primaryCookieName: string;
  embedCookieName: string;
  oauthCookiePrefix: string;
  secureCookies: boolean;
}>;

export type AuthSessionRuntimeEnvVariable =
  | RuntimeEnvironmentVariable
  | 'DAOYUAN_AUTH_SESSION_SECRET';

export type AuthOriginRuntimeConfig = Readonly<{
  authOrigin: string;
}>;

export type AuthOriginRuntimeEnvVariable =
  | RuntimeEnvironmentVariable
  | 'DAOYUAN_AUTH_ORIGIN';

export class AuthSessionConfigurationError extends Error {
  readonly code = 'AUTH_SESSION_CONFIGURATION_INVALID';

  constructor(readonly invalidVariables: readonly AuthSessionRuntimeEnvVariable[], options?: ErrorOptions) {
    super('Authentication session runtime is unavailable', options);
    this.name = 'AuthSessionConfigurationError';
  }
}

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
  environment: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<AuthOriginRuntimeConfig, AuthOriginRuntimeEnvVariable> {
  const resolvedEnvironment = resolveRuntimeEnvironment(environment);
  const invalidVariables: AuthOriginRuntimeEnvVariable[] = [
    ...resolvedEnvironment.invalidVariables,
  ];
  const authOrigin = parseAuthOrigin(
    environment.DAOYUAN_AUTH_ORIGIN,
    resolvedEnvironment.environment,
  );

  if (!authOrigin) invalidVariables.push('DAOYUAN_AUTH_ORIGIN');
  if (!authOrigin || invalidVariables.length > 0) {
    return { config: null, invalidVariables };
  }
  return {
    config: Object.freeze({ authOrigin }),
    invalidVariables,
  };
}

/** Exactly 32 random bytes in canonical padded Base64. */
function decodeSessionSecret(value: string | undefined): Uint8Array | null {
  const secret = value === undefined ? null : decodeCanonicalBase64(value);
  return secret?.length === 32 ? secret : null;
}

export function parseAuthSessionRuntimeConfigSchema(
  environment: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<AuthSessionRuntimeConfig, AuthSessionRuntimeEnvVariable> {
  const resolvedEnvironment = resolveRuntimeEnvironment(environment);
  const invalidVariables: AuthSessionRuntimeEnvVariable[] = [
    ...resolvedEnvironment.invalidVariables,
  ];
  const sessionSecret = decodeSessionSecret(environment.DAOYUAN_AUTH_SESSION_SECRET);
  if (!sessionSecret) invalidVariables.push('DAOYUAN_AUTH_SESSION_SECRET');
  if (!resolvedEnvironment.environment || !sessionSecret) {
    return { config: null, invalidVariables };
  }

  const secureCookies = resolvedEnvironment.environment !== 'development';
  return {
    config: Object.freeze({
      environment: resolvedEnvironment.environment,
      sessionSecret,
      primaryCookieName: secureCookies
        ? '__Host-daoyuan-session'
        : 'daoyuan-session-development',
      embedCookieName: secureCookies
        ? '__Host-daoyuan-embed-session'
        : 'daoyuan-embed-session-development',
      oauthCookiePrefix: secureCookies
        ? '__Host-daoyuan-oauth-'
        : 'daoyuan-oauth-development-',
      secureCookies,
    }),
    invalidVariables,
  };
}

export function readAuthSessionRuntimeConfig(
  environment: Readonly<Record<string, string | undefined>>,
): AuthSessionRuntimeConfig {
  const parsed = parseAuthSessionRuntimeConfigSchema(environment);
  if (!parsed.config) throw new AuthSessionConfigurationError(parsed.invalidVariables);
  return parsed.config;
}
