import {
  decodeCanonicalBase64Secret,
  parseRuntimeEnvironment,
  type ConfigSchemaResult,
  type RuntimeEnvironment,
} from '../config-schema';

export type AuthEnvironment = RuntimeEnvironment;

export type AuthOwnedSessionRuntimeConfig = {
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
  primaryCookieName: string;
  embedCookieName: string;
  oauthCookiePrefix: string;
  secureCookies: boolean;
};

export type AuthOwnedDiscordOAuthRuntimeConfig = AuthOwnedSessionRuntimeConfig & {
  authOrigin: string;
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
};

export type AuthRuntimeEnvVariable =
  | 'VERCEL_ENV'
  | 'DAOYUAN_AUTH_SESSION_SECRET'
  | 'DAOYUAN_AUTH_ORIGIN'
  | 'DAOYUAN_DISCORD_CLIENT_ID'
  | 'DAOYUAN_DISCORD_CLIENT_SECRET';

const DISCORD_CALLBACK_PATH = '/api/auth/discord/callback';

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
    const isLoopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]';
    return environment === 'development' && url.protocol === 'http:' && isLoopback
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

export function parseAuthSessionRuntimeConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<AuthOwnedSessionRuntimeConfig, AuthRuntimeEnvVariable> {
  const invalidVariables: AuthRuntimeEnvVariable[] = [];
  const environment = parseRuntimeEnvironment(env.VERCEL_ENV);
  const sessionSecret = decodeCanonicalBase64Secret(env.DAOYUAN_AUTH_SESSION_SECRET, {
    minimumBytes: 32,
    exactBytes: 32,
  });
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

export function parseDiscordOAuthRuntimeConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): ConfigSchemaResult<AuthOwnedDiscordOAuthRuntimeConfig, AuthRuntimeEnvVariable> {
  const session = parseAuthSessionRuntimeConfigSchema(env);
  const invalidVariables = [...session.invalidVariables];
  const environment = parseRuntimeEnvironment(env.VERCEL_ENV);
  const authOrigin = parseAuthOrigin(env.DAOYUAN_AUTH_ORIGIN, environment);
  const clientId = env.DAOYUAN_DISCORD_CLIENT_ID;
  const clientSecret = env.DAOYUAN_DISCORD_CLIENT_SECRET;

  if (!authOrigin) invalidVariables.push('DAOYUAN_AUTH_ORIGIN');
  if (!clientId || clientId.trim() !== clientId || !/^\d{1,32}$/u.test(clientId)) {
    invalidVariables.push('DAOYUAN_DISCORD_CLIENT_ID');
  }
  if (!clientSecret || clientSecret.trim() !== clientSecret || clientSecret.length > 256) {
    invalidVariables.push('DAOYUAN_DISCORD_CLIENT_SECRET');
  }
  if (!session.config || !authOrigin || !clientId || !clientSecret || invalidVariables.length > 0) {
    return { config: null, invalidVariables };
  }

  return {
    config: {
      ...session.config,
      authOrigin,
      clientId,
      clientSecret,
      callbackUrl: new URL(`${authOrigin}${DISCORD_CALLBACK_PATH}`).toString(),
    },
    invalidVariables,
  };
}
