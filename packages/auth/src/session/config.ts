import { z } from 'zod';

export const authEnvironmentSchema = z.enum(['production', 'preview', 'development']);

const canonicalSessionSecretSchema = z.string().superRefine((value, context) => {
  if (value.trim() !== value || value.length % 4 !== 0) {
    context.addIssue({ code: 'custom', message: 'Expected canonical Base64' });
    return;
  }
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)) {
    context.addIssue({ code: 'custom', message: 'Expected canonical Base64' });
    return;
  }
  try {
    const decoded = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
    if (decoded.length !== 32 || btoa(String.fromCharCode(...decoded)) !== value) {
      context.addIssue({ code: 'custom', message: 'Expected a canonical 32-byte secret' });
    }
  } catch {
    context.addIssue({ code: 'custom', message: 'Expected canonical Base64' });
  }
});

export type AuthEnvironment = z.infer<typeof authEnvironmentSchema>;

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
  | 'VERCEL_ENV'
  | 'DAOYUAN_AUTH_SESSION_SECRET';

export type AuthOriginRuntimeConfig = Readonly<{
  authOrigin: string;
}>;

export type AuthOriginRuntimeEnvVariable =
  | 'VERCEL_ENV'
  | 'DAOYUAN_AUTH_ORIGIN';

export class AuthSessionConfigurationError extends Error {
  readonly code = 'AUTH_SESSION_CONFIGURATION_INVALID';

  constructor(readonly invalidVariables: readonly AuthSessionRuntimeEnvVariable[]) {
    super('Authentication session runtime is unavailable');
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
  const invalidVariables: AuthOriginRuntimeEnvVariable[] = [];
  const authEnvironment = authEnvironmentSchema.safeParse(environment.VERCEL_ENV);
  const authOrigin = parseAuthOrigin(
    environment.DAOYUAN_AUTH_ORIGIN,
    authEnvironment.success ? authEnvironment.data : null,
  );

  if (!authEnvironment.success) invalidVariables.push('VERCEL_ENV');
  if (!authOrigin) invalidVariables.push('DAOYUAN_AUTH_ORIGIN');
  if (!authOrigin || invalidVariables.length > 0) {
    return { config: null, invalidVariables };
  }
  return {
    config: Object.freeze({ authOrigin }),
    invalidVariables,
  };
}

function decodeSessionSecret(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

export function parseAuthSessionRuntimeConfigSchema(
  environment: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<AuthSessionRuntimeConfig, AuthSessionRuntimeEnvVariable> {
  const invalidVariables: AuthSessionRuntimeEnvVariable[] = [];
  const authEnvironment = authEnvironmentSchema.safeParse(environment.VERCEL_ENV);
  const sessionSecret = canonicalSessionSecretSchema.safeParse(
    environment.DAOYUAN_AUTH_SESSION_SECRET,
  );
  if (!authEnvironment.success) invalidVariables.push('VERCEL_ENV');
  if (!sessionSecret.success) invalidVariables.push('DAOYUAN_AUTH_SESSION_SECRET');
  if (!authEnvironment.success || !sessionSecret.success) {
    return { config: null, invalidVariables };
  }

  const secureCookies = authEnvironment.data !== 'development';
  return {
    config: Object.freeze({
      environment: authEnvironment.data,
      sessionSecret: decodeSessionSecret(sessionSecret.data),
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
