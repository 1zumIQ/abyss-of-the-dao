import 'server-only';

export type AuthEnvironment = 'production' | 'preview' | 'development';

export type AuthSessionRuntimeConfig = {
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
  accountHmacSecret: Uint8Array;
  primaryCookieName: string;
  embedCookieName: string;
  oauthCookiePrefix: string;
  secureCookies: boolean;
};

export type DiscordOAuthRuntimeConfig = AuthSessionRuntimeConfig & {
  authOrigin: string;
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
};

export class AuthConfigError extends Error {
  constructor() {
    super('Authentication runtime is unavailable');
    this.name = 'AuthConfigError';
  }
}

const DISCORD_CALLBACK_PATH = '/api/auth/discord/callback';

function parseEnvironment(value: string | undefined): AuthEnvironment {
  if (value === 'production' || value === 'preview' || value === 'development') return value;
  throw new AuthConfigError();
}

function decodeSecret(value: string | undefined, exactBytes?: number): Uint8Array {
  if (!value || value.trim() !== value || value.length % 4 !== 0) throw new AuthConfigError();
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)) {
    throw new AuthConfigError();
  }
  const decoded = Buffer.from(value, 'base64');
  if (
    decoded.length < 32
    || (exactBytes !== undefined && decoded.length !== exactBytes)
    || decoded.toString('base64') !== value
  ) throw new AuthConfigError();
  return decoded;
}

function readAuthOrigin(value: string | undefined, environment: AuthEnvironment): string {
  if (!value || value.trim() !== value) throw new AuthConfigError();
  try {
    const url = new URL(value);
    if (
      url.origin !== value
      || url.username
      || url.password
      || url.pathname !== '/'
      || url.search
      || url.hash
    ) throw new AuthConfigError();
    if (url.protocol === 'https:') return url.origin;
    const isLoopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]';
    if (environment === 'development' && url.protocol === 'http:' && isLoopback) return url.origin;
    throw new AuthConfigError();
  } catch (error) {
    if (error instanceof AuthConfigError) throw error;
    throw new AuthConfigError();
  }
}

function readClientId(value: string | undefined): string {
  if (!value || value.trim() !== value || !/^\d{1,32}$/u.test(value)) throw new AuthConfigError();
  return value;
}

function readClientSecret(value: string | undefined): string {
  if (!value || value.trim() !== value || value.length > 256) throw new AuthConfigError();
  return value;
}

function readCallbackUrl(
  authOrigin: string,
  environment: AuthEnvironment,
  bypassSecret: string | undefined,
): string {
  const url = new URL(`${authOrigin}${DISCORD_CALLBACK_PATH}`);
  if (environment !== 'preview') return url.toString();
  if (!bypassSecret || bypassSecret.trim() !== bypassSecret || bypassSecret.length > 256) {
    throw new AuthConfigError();
  }
  url.searchParams.set('x-vercel-protection-bypass', bypassSecret);
  url.searchParams.set('x-vercel-set-bypass-cookie', 'true');
  return url.toString();
}

export function readAuthSessionRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): AuthSessionRuntimeConfig {
  const environment = parseEnvironment(env.VERCEL_ENV);
  const secureCookies = environment !== 'development';
  return {
    environment,
    sessionSecret: decodeSecret(env.DAOYUAN_AUTH_SESSION_SECRET, 32),
    accountHmacSecret: decodeSecret(env.APPLAUSE_IP_HMAC_SECRET),
    primaryCookieName: secureCookies ? '__Host-daoyuan-session' : 'daoyuan-session-development',
    embedCookieName: secureCookies ? '__Host-daoyuan-embed-session' : 'daoyuan-embed-session-development',
    oauthCookiePrefix: secureCookies ? '__Host-daoyuan-oauth-' : 'daoyuan-oauth-development-',
    secureCookies,
  };
}

export function readDiscordOAuthRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
): DiscordOAuthRuntimeConfig {
  const session = readAuthSessionRuntimeConfig(env);
  const authOrigin = readAuthOrigin(env.DAOYUAN_AUTH_ORIGIN, session.environment);
  return {
    ...session,
    authOrigin,
    clientId: readClientId(env.DAOYUAN_DISCORD_CLIENT_ID),
    clientSecret: readClientSecret(env.DAOYUAN_DISCORD_CLIENT_SECRET),
    callbackUrl: readCallbackUrl(authOrigin, session.environment, env.VERCEL_AUTOMATION_BYPASS_SECRET),
  };
}
