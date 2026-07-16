export type AuthEnvironment = 'production' | 'preview' | 'development';

export type DiscordOAuthRuntimeConfig = {
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
  primaryCookieName: string;
  embedCookieName: string;
  oauthCookiePrefix: string;
  secureCookies: boolean;
  authOrigin: string;
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
};

export type DiscordOAuthProviderConfig = Pick<
  DiscordOAuthRuntimeConfig,
  'authOrigin' | 'clientId' | 'clientSecret' | 'callbackUrl'
>;

export type DiscordOAuthRuntimeEnvVariable =
  | 'DAOYUAN_AUTH_ORIGIN'
  | 'DAOYUAN_DISCORD_CLIENT_ID'
  | 'DAOYUAN_DISCORD_CLIENT_SECRET';

export type DiscordOAuthProviderConfigSchemaResult = Readonly<{
  config: DiscordOAuthProviderConfig | null;
  invalidVariables: readonly DiscordOAuthRuntimeEnvVariable[];
}>;

const DISCORD_CALLBACK_PATH = '/api/auth/discord/callback';

function parseRuntimeEnvironment(value: string | undefined): AuthEnvironment | null {
  return value === 'production' || value === 'preview' || value === 'development'
    ? value
    : null;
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

export function parseDiscordOAuthProviderConfigSchema(
  env: Readonly<Record<string, string | undefined>>,
): DiscordOAuthProviderConfigSchemaResult {
  const invalidVariables: DiscordOAuthRuntimeEnvVariable[] = [];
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
  if (!authOrigin || !clientId || !clientSecret || invalidVariables.length > 0) {
    return { config: null, invalidVariables };
  }
  return {
    config: {
      authOrigin,
      clientId,
      clientSecret,
      callbackUrl: new URL(`${authOrigin}${DISCORD_CALLBACK_PATH}`).toString(),
    },
    invalidVariables,
  };
}
