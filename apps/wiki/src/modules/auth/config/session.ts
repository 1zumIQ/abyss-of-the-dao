export type AuthEnvironment = 'production' | 'preview' | 'development';

export type ConfigSchemaResult<TConfig, TVariable extends string> = Readonly<{
  config: TConfig | null;
  invalidVariables: readonly TVariable[];
}>;

export type AuthSessionRuntimeConfig = {
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
  primaryCookieName: string;
  embedCookieName: string;
  oauthCookiePrefix: string;
  secureCookies: boolean;
};

export type AuthSessionRuntimeEnvVariable =
  | 'VERCEL_ENV'
  | 'DAOYUAN_AUTH_SESSION_SECRET';

function parseRuntimeEnvironment(value: string | undefined): AuthEnvironment | null {
  return value === 'production' || value === 'preview' || value === 'development'
    ? value
    : null;
}

function decodeSessionSecret(value: string | undefined): Uint8Array | null {
  if (!value || value.trim() !== value || value.length % 4 !== 0) return null;
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)) {
    return null;
  }
  let binary: string;
  try {
    binary = atob(value);
  } catch {
    return null;
  }
  const decoded = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return decoded.length === 32
    && btoa(String.fromCharCode(...decoded)) === value
    ? decoded
    : null;
}

export function parseAuthSessionRuntimeConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<AuthSessionRuntimeConfig, AuthSessionRuntimeEnvVariable> {
  const invalidVariables: AuthSessionRuntimeEnvVariable[] = [];
  const environment = parseRuntimeEnvironment(env.VERCEL_ENV);
  const sessionSecret = decodeSessionSecret(env.DAOYUAN_AUTH_SESSION_SECRET);
  if (!environment) invalidVariables.push('VERCEL_ENV');
  if (!sessionSecret) invalidVariables.push('DAOYUAN_AUTH_SESSION_SECRET');
  if (!environment || !sessionSecret) return { config: null, invalidVariables };

  const secureCookies = environment !== 'development';
  return {
    config: {
      environment,
      sessionSecret,
      primaryCookieName: secureCookies ? '__Host-daoyuan-session' : 'daoyuan-session-development',
      embedCookieName: secureCookies ? '__Host-daoyuan-embed-session' : 'daoyuan-embed-session-development',
      oauthCookiePrefix: secureCookies ? '__Host-daoyuan-oauth-' : 'daoyuan-oauth-development-',
      secureCookies,
    },
    invalidVariables,
  };
}
